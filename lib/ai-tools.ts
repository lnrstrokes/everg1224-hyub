/**
 * AI tool definitions and their server-side implementations.
 *
 * Every tool here is executable ONLY on the server. The chat endpoint receives
 * a tool NAME and ARGS from the model, never from the browser, so a client
 * cannot invoke `write_to_sheet` with arbitrary payloads of its own choosing
 * beyond what the model decided — and the model only ever sees data we gave it.
 */

import {
  appendRows,
  ensureSheetHeaders,
  ensureSheetTab,
  readSheetObjects,
  updateRange,
  type ServiceAccount,
} from './google-sheets.js';
import { discoverChannelsByKeyword, scanChannel, type ChannelScanResult } from './youtube-pipeline.js';
import { logActivity } from './activity-log.js';

/** Canonical tab names — one place, so tools and UI can never disagree. */
export const TABS = {
  analytics: 'Analytics',
  outreachQueue: 'Outreach_Queue',
  outreachLog: 'Outreach_Log',
  audit: 'Audit',
} as const;

/**
 * The exact schema the analyst is instructed to initialise.
 * Last_3_Video_* columns exist so "consistency" is always traceable to real
 * videos rather than an opaque score.
 */
export const ANALYTICS_HEADERS = [
  'Channel_ID',
  'Channel_Name',
  'Channel_URL',
  'Subscribers',
  'Channel_Total_Views',
  'Is_Institutional',
  'Institutional_Domain',
  'Last_3_Video_1_Title',
  'Last_3_Video_1_Views',
  'Last_3_Video_2_Title',
  'Last_3_Video_2_Views',
  'Last_3_Video_3_Title',
  'Last_3_Video_3_Views',
  'Last_3_Total_Views',
  'Last_3_Median_Views',
  'Last_3_CV',
  'Consistency',
  'Actionable_Clean',
  'Scanned_At',
] as const;

// Outreach_Queue is now the Approved Contacts list: it is exported to CSV and
// used by the separate email-outreach PWA. Nothing in this app sends email.
export const OUTREACH_QUEUE_HEADERS = [
  'Lead_ID',
  'Channel_ID',
  'Channel_Name',
  'Email',
  'Video_Title',
  'Video_URL',
  'Last_3_Total_Views',
  'Is_Institutional',
  'Approved_At',
  'Status',
  'Sent_At',
  'Send_Error',
  'Phone',
  'WhatsApp_Link',
] as const;

export interface ToolContext {
  serviceAccount: ServiceAccount | null;
  sheetId: string;
  youtubeApiKey: string;
}

export interface ToolResult {
  ok: boolean;
  /** Parsed payload the model receives as the function response. */
  data: unknown;
}

function requireSheet(ctx: ToolContext): { sa: ServiceAccount; sheetId: string } {
  if (!ctx.serviceAccount) {
    throw new Error(
      'Google Service Account JSON is not configured. Add it in Settings → Google Workspace.'
    );
  }
  if (!ctx.sheetId) {
    throw new Error('Google Sheet ID is not configured. Add it in Settings → Google Workspace.');
  }
  return { sa: ctx.serviceAccount, sheetId: ctx.sheetId };
}

/** Flattens a scan result into the exact Analytics row shape. */
export function scanToAnalyticsRow(r: ChannelScanResult): (string | number | boolean)[] {
  const v = r.videos;
  const actionableClean = !r.isInstitutional;
  return [
    r.channelId,
    r.channelTitle,
    r.channelUrl,
    r.subscribers,
    r.channelTotalViews,
    r.isInstitutional ? 'TRUE' : 'FALSE',
    r.institutionalDomain || '',
    v[0]?.title || '',
    v[0]?.views ?? '',
    v[1]?.title || '',
    v[1]?.views ?? '',
    v[2]?.title || '',
    v[2]?.views ?? '',
    r.lastThreeTotalViews,
    r.lastThreeMedianViews,
    r.lastThreeCv ?? '',
    r.consistencyLabel,
    actionableClean ? 'TRUE' : 'FALSE',
    new Date().toISOString(),
  ];
}

/* -------------------------------------------------------------------------- */
/* Tool implementations                                                       */
/* -------------------------------------------------------------------------- */

async function createGoogleSheetHeaders(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const { sa, sheetId } = requireSheet(ctx);
  const tab = typeof args.tab === 'string' && args.tab.trim() ? args.tab.trim() : TABS.analytics;
  const headers = tab === TABS.analytics ? [...ANALYTICS_HEADERS] : [...OUTREACH_QUEUE_HEADERS];

  await ensureSheetTab(sa, sheetId, tab, []);
  await updateRange(sa, sheetId, `'${tab.replace(/'/g, "''")}'!A1`, [headers]);

  return {
    ok: true,
    data: { tab, headersWritten: headers.length, headers },
  };
}

async function writeToSheet(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const { sa, sheetId } = requireSheet(ctx);
  const tab = typeof args.tab === 'string' && args.tab.trim() ? args.tab.trim() : TABS.analytics;
  const rows = Array.isArray(args.rows) ? (args.rows as unknown[][]) : [];

  if (!rows.length) {
    return { ok: false, data: { error: 'No rows supplied to write_to_sheet.' } };
  }

  // Coerce every cell to something Sheets accepts; nested objects would corrupt
  // the sheet silently, so they are stringified rather than passed through.
  const safeRows = rows.map((row) =>
    (Array.isArray(row) ? row : [row]).map((cell) => {
      if (cell === null || cell === undefined) return '';
      if (typeof cell === 'object') return JSON.stringify(cell);
      return cell as string | number | boolean;
    })
  );

  const headers = tab === TABS.analytics ? [...ANALYTICS_HEADERS] : [...OUTREACH_QUEUE_HEADERS];
  const { appended } = await appendRows(sa, sheetId, tab, headers, safeRows);

  return { ok: true, data: { tab, appended } };
}

async function readSheet(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const { sa, sheetId } = requireSheet(ctx);
  const tab = typeof args.tab === 'string' && args.tab.trim() ? args.tab.trim() : TABS.analytics;
  const limit = Math.min(Math.max(Number(args.limit) || 500, 1), 2000);

  const rows = await readSheetObjects(sa, sheetId, tab);
  const sliced = rows.slice(0, limit);

  // Give the model the derived totals it must never recompute by hand, so the
  // auditor's "recalculate the math" step has a reference to compare against.
  const cleanRows = sliced.filter((r) => String(r.Is_Institutional).toUpperCase() !== 'TRUE');
  const totalMarketViews = sliced.reduce((acc, r) => acc + (Number(r.Last_3_Total_Views) || 0), 0);
  const actionableCleanViews = cleanRows.reduce((acc, r) => acc + (Number(r.Last_3_Total_Views) || 0), 0);

  return {
    ok: true,
    data: {
      tab,
      rowCount: sliced.length,
      truncated: rows.length > limit,
      derived: {
        totalMarketViews,
        actionableCleanViews,
        actionableCleanChannelCount: cleanRows.length,
        institutionalChannelCount: sliced.length - cleanRows.length,
      },
      rows: sliced,
    },
  };
}

async function fetchYoutubeData(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  if (!ctx.youtubeApiKey) {
    throw new Error('YouTube API key is not configured. Add it in Settings → AI Provider Keys.');
  }

  const explicit = Array.isArray(args.channels)
    ? (args.channels as unknown[]).map(String).filter(Boolean)
    : [];
  const keyword = typeof args.keyword === 'string' ? args.keyword.trim() : '';

  let targets: string[] = explicit;
  if (!targets.length && keyword) {
    const discovered = await discoverChannelsByKeyword(keyword, ctx.youtubeApiKey, 8);
    targets = discovered.map((d) => d.channelId);
  }

  if (!targets.length) {
    await logActivity(ctx.serviceAccount, ctx.sheetId, {
      action: 'search',
      status: 'error',
      target: keyword || 'no channels supplied',
      detail: 'no channels to scan',
    });
    return {
      ok: false,
      data: { error: 'Provide either `channels` (ids/handles) or a `keyword` to discover channels.' },
    };
  }

  const limited = targets.slice(0, 10);
  const results: ChannelScanResult[] = [];
  for (const target of limited) {
    results.push(await scanChannel(target, ctx.youtubeApiKey, 3));
  }

  const failed = results.filter((r) => r.error);

  // Every search is logged, including partial failures, so a scan is traceable
  // even when the model's reply is later lost or the transcript is cleared.
  await logActivity(ctx.serviceAccount, ctx.sheetId, {
    action: 'search',
    status: failed.length ? 'error' : 'ok',
    target: keyword ? `keyword: ${keyword}` : limited.join(', '),
    detail: `scanned ${results.length} channel(s), ${
      results.filter((r) => r.isInstitutional).length
    } institutional, ${failed.length} failed${
      failed.length ? `: ${failed.map((r) => `${r.channelId} (${r.error})`).join('; ')}` : ''
    }`,
  });

  return {
    ok: true,
    data: {
      scanned: results.length,
      institutionalCount: results.filter((r) => r.isInstitutional).length,
      failed: failed.map((r) => ({ channelId: r.channelId, error: r.error })),
      channels: results.map((r) => ({
        channelId: r.channelId,
        channelTitle: r.channelTitle,
        isInstitutional: r.isInstitutional,
        institutionalDomain: r.institutionalDomain,
        lastThreeTotalViews: r.lastThreeTotalViews,
        lastThreeMedianViews: r.lastThreeMedianViews,
        consistency: r.consistencyLabel,
        videos: r.videos.map((v) => ({ position: v.position, title: v.title, views: v.views })),
      })),
      /** Ready-made rows for write_to_sheet, so the model cannot mangle the order. */
      rowsForSheet: results.map(scanToAnalyticsRow),
      headers: [...ANALYTICS_HEADERS],
    },
  };
}

async function approveOutreachLead(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolResult> {
  const { sa, sheetId } = requireSheet(ctx);

  const channelId = String(args.channelId || '').trim();
  const channelName = String(args.channelName || '').trim();
  const email = String(args.email || '').trim();
  const phone = String(args.phone || '').trim();
  // A saved wa.me link wins; otherwise derive it from the phone number.
  const digits = phone.replace(/[^\d]/g, '');
  const whatsappLink = String(args.whatsappLink || '').trim() || (digits ? `https://wa.me/${digits}` : '');

  if (!channelId && !channelName) {
    return { ok: false, data: { error: 'channelId or channelName is required.' } };
  }

  // Guard rail: never queue an institutional channel, even if the model asks.
  // This is the business rule, enforced in code rather than trusted to the prompt.
  const analyticsRows = await readSheetObjects(sa, sheetId, TABS.analytics);
  const match = analyticsRows.find(
    (r) =>
      (channelId && r.Channel_ID === channelId) ||
      (channelName && (r.Channel_Name || '').toLowerCase() === channelName.toLowerCase())
  );

  if (!match) {
    return {
      ok: false,
      data: {
        error: `No Analytics row found for ${channelId || channelName}. Run fetch_youtube_data and write_to_sheet first.`,
      },
    };
  }

  if (String(match.Is_Institutional).toUpperCase() === 'TRUE') {
    return {
      ok: false,
      data: {
        error: `"${match.Channel_Name}" is institutional (${match.Institutional_Domain}) and cannot be added to the outreach queue.`,
        isInstitutional: true,
      },
    };
  }

  const queueRows = await readSheetObjects(sa, sheetId, TABS.outreachQueue);
  if (queueRows.some((r) => r.Channel_ID === match.Channel_ID)) {
    return { ok: false, data: { error: `"${match.Channel_Name}" is already in the outreach queue.` } };
  }

  const leadId = `L-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const row = [
    leadId,
    match.Channel_ID || channelId,
    match.Channel_Name || channelName,
    email,
    match.Last_3_Video_1_Title || '',
    match.Channel_ID ? `https://www.youtube.com/watch?v=` : '',
    Number(match.Last_3_Total_Views) || 0,
    'FALSE',
    new Date().toISOString(),
    'approved',
    '',
    '',
    phone,
    whatsappLink,
  ];

  // Extend the header row first: older sheets only have 12 columns, and a row
  // with 14 values under a 12-column header would lose Phone/WhatsApp_Link.
  await ensureSheetHeaders(sa, sheetId, TABS.outreachQueue, [...OUTREACH_QUEUE_HEADERS]);
  await appendRows(sa, sheetId, TABS.outreachQueue, [...OUTREACH_QUEUE_HEADERS], [row]);

  const contactNote = [email && `email ${email}`, phone && `WhatsApp ${phone}`]
    .filter(Boolean)
    .join(' · ');
  await logActivity(ctx.serviceAccount, ctx.sheetId, {
    action: 'lead',
    status: 'ok',
    target: `${match.Channel_Name || channelName} (${match.Channel_ID || channelId})`,
    detail: contactNote ? `approved with ${contactNote}` : 'approved without contact details',
  });

  return {
    ok: true,
    data: {
      leadId,
      channelId: match.Channel_ID || channelId,
      channelName: match.Channel_Name || channelName,
      status: 'approved',
      email,
      phone,
      whatsappLink,
      note: 'Approved for export. No email is sent from this app — download the CSV in the Leads tab.',
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Dispatch                                                                   */
/* -------------------------------------------------------------------------- */

export type ToolName =
  | 'create_google_sheet_headers'
  | 'write_to_sheet'
  | 'read_sheet'
  | 'fetch_youtube_data'
  | 'approve_outreach_lead';

export const TOOL_NAMES: ToolName[] = [
  'create_google_sheet_headers',
  'write_to_sheet',
  'read_sheet',
  'fetch_youtube_data',
  'approve_outreach_lead',
];

/** Groq's auditor is read-only by design — it verifies, it never writes. */
export const GROQ_TOOL_NAMES: ToolName[] = ['read_sheet'];

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolResult> {
  const safeArgs = args && typeof args === 'object' ? args : {};
  try {
    switch (name) {
      case 'create_google_sheet_headers':
        return await createGoogleSheetHeaders(ctx, safeArgs);
      case 'write_to_sheet':
        return await writeToSheet(ctx, safeArgs);
      case 'read_sheet':
        return await readSheet(ctx, safeArgs);
      case 'fetch_youtube_data':
        return await fetchYoutubeData(ctx, safeArgs);
      case 'approve_outreach_lead':
        return await approveOutreachLead(ctx, safeArgs);
      default:
        return { ok: false, data: { error: `Unknown tool: ${name}` } };
    }
  } catch (err: any) {
    // A tool failure is data for the model, not a 500 for the user: it must be
    // able to explain what went wrong and try a different approach.
    return { ok: false, data: { error: err?.message || 'tool execution failed' } };
  }
}
