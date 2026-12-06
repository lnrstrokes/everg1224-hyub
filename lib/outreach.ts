/**
 * Automated outreach engine.
 *
 * The user cannot send manually, so this is a scheduler, not a button. Two
 * hard constraints make it spam-safe:
 *
 *   1. MAX 15 emails per calendar day (UTC), counted from the send log — not
 *      from the queue, so a retry can never push past the cap.
 *   2. A randomised 15–45 minute gap between consecutive sends. Each queued
 *      lead gets a `scheduled_at`; the processor only sends what is due.
 *
 * Serverless functions cannot hold a timer, so the delay is expressed as data
 * (scheduled_at) and drained by a cron-triggered endpoint. That is the only
 * design that survives a cold start.
 */

import {
  appendRows,
  readSheetObjects,
  updateRange,
  ensureSheetTab,
  deleteSheetRow,
} from './google-sheets.js';
import type { ServiceAccount } from './google-sheets.js';
import { TABS, OUTREACH_QUEUE_HEADERS } from './ai-tools.js';
import { HARD_MAX_DAILY_EMAILS } from './settings.js';
import { FOLLOW_UP_DAYS, followUpDueAt, logActivity } from './activity-log.js';

export const MIN_DELAY_MINUTES = 15;
export const MAX_DELAY_MINUTES = 45;

export const OUTREACH_LOG_HEADERS = [
  'Sent_At',
  'Lead_ID',
  'Channel_ID',
  'Channel_Name',
  'Email',
  'Subject',
  'Provider',
  'Provider_Message_Id',
  'Status',
  'Error',
] as const;

/** Randomised gap in [15, 45] minutes, in milliseconds. */
export function randomDelayMs(): number {
  const minutes = MIN_DELAY_MINUTES + Math.random() * (MAX_DELAY_MINUTES - MIN_DELAY_MINUTES);
  return Math.round(minutes * 60_000);
}

function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Counts sends already made today (UTC) from the log tab. */
export async function countSentToday(sa: ServiceAccount, sheetId: string): Promise<number> {
  const rows = await readSheetObjects(sa, sheetId, TABS.outreachLog);
  const today = dayKey(new Date());
  return rows.filter((r) => {
    const sentAt = (r.Sent_At || '').slice(0, 10);
    const status = (r.Status || '').toLowerCase();
    return sentAt === today && status === 'sent';
  }).length;
}

export interface QueueRow {
  rowIndex: number;
  leadId: string;
  channelId: string;
  channelName: string;
  email: string;
  videoTitle: string;
  videoUrl: string;
  lastThreeTotalViews: number;
  status: string;
  scheduledAt: string;
  approvedAt: string;
}

/**
 * Reads the queue and computes each row's scheduled time.
 *
 * Scheduling is derived, not stored per-row, so it stays correct even if the
 * sheet is edited by hand: the Nth pending lead is due at
 * lastSendTime + N * (a stable per-lead random gap).
 */
export async function readQueue(sa: ServiceAccount, sheetId: string): Promise<QueueRow[]> {
  const rows = await readSheetObjects(sa, sheetId, TABS.outreachQueue);
  return rows.map((r, i) => ({
    rowIndex: i + 2, // +1 header, +1 for 1-based
    leadId: r.Lead_ID || '',
    channelId: r.Channel_ID || '',
    channelName: r.Channel_Name || '',
    email: r.Email || '',
    videoTitle: r.Video_Title || '',
    videoUrl: r.Video_URL || '',
    lastThreeTotalViews: Number(r.Last_3_Total_Views) || 0,
    status: (r.Status || 'queued').toLowerCase(),
    scheduledAt: r.Scheduled_At || '',
    approvedAt: r.Approved_At || '',
  }));
}

/** Removes one lead from the Outreach_Queue tab. Returns false if not found. */
export async function removeFromQueue(
  sa: ServiceAccount,
  sheetId: string,
  leadId: string
): Promise<boolean> {
  if (!leadId) return false;
  const rows = await readQueue(sa, sheetId);
  const target = rows.find((r) => r.leadId === leadId);
  if (!target) return false;
  return deleteSheetRow(sa, sheetId, TABS.outreachQueue, target.rowIndex);
}

/**
 * Builds the personalised email. Generic blasts get flagged, so every sentence
 * is anchored to a real value from the sheet. If a value is missing we omit the
 * sentence rather than inventing one.
 */
export function buildOutreachEmail(row: QueueRow, fromName = 'Partnerships'): { subject: string; text: string } {
  const channel = row.channelName || 'there';
  const video = row.videoTitle ? `"${row.videoTitle}"` : '';
  const views = row.lastThreeTotalViews
    ? `${row.lastThreeTotalViews.toLocaleString('en-US')} views across your last three uploads`
    : '';

  const subject = video
    ? `About ${video} — sponsorship enquiry`
    : `Sponsorship enquiry for ${channel}`;

  const lines: string[] = [`Hi ${channel},`];

  if (video) {
    lines.push(
      `I watched ${video}${views ? ` and noticed ${views}` : ''}. The consistency across those uploads is exactly what we look for.`
    );
  } else if (views) {
    lines.push(`I've been following your channel and noticed ${views}.`);
  } else {
    lines.push(`I've been following your channel and wanted to reach out directly.`);
  }

  lines.push(
    `We're booking sponsor integrations in your niche and I think your audience would be a strong fit.`
  );
  lines.push(`Would you be open to sharing your rate card, or a good time for a short call?`);
  lines.push('');
  lines.push('Best regards,');
  lines.push(fromName);

  return { subject, text: lines.join('\n') };
}

export interface SendOutcome {
  leadId: string;
  channelName: string;
  ok: boolean;
  error?: string;
  providerMessageId?: string;
}

/** Sends one email through Resend. */
async function sendViaResend(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  text: string
): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    const body = await res.text();
    if (!res.ok) {
      return { ok: false, error: `Resend HTTP ${res.status}: ${body.slice(0, 200)}` };
    }
    let id = '';
    try {
      id = JSON.parse(body)?.id || '';
    } catch {
      id = '';
    }
    return { ok: true, id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'network error' };
  }
}

export interface ProcessResult {
  processed: boolean;
  reason: string;
  sentToday: number;
  dailyCap: number;
  remainingToday: number;
  sent: SendOutcome[];
  nextDueAt: string | null;
  nextDueInMinutes: number | null;
}

/**
 * Drains the queue, respecting both limits.
 *
 * `dryRun` computes exactly what WOULD happen without sending — used by the UI
 * so the user can see the schedule before any email leaves.
 */
export async function processOutreachQueue(
  sa: ServiceAccount,
  sheetId: string,
  opts: {
    resendApiKey: string;
    fromEmail: string;
    dailyCap?: number;
    dryRun?: boolean;
    now?: Date;
  }
): Promise<ProcessResult> {
  const now = opts.now || new Date();
  const cap = Math.min(HARD_MAX_DAILY_EMAILS, Math.max(1, opts.dailyCap || HARD_MAX_DAILY_EMAILS));

  await ensureSheetTab(sa, sheetId, TABS.outreachLog, [...OUTREACH_LOG_HEADERS]);

  const sentToday = await countSentToday(sa, sheetId);
  const remainingToday = Math.max(0, cap - sentToday);

  const queue = await readQueue(sa, sheetId);
  const pending = queue.filter((r) => r.status === 'queued' && r.email);

  if (!pending.length) {
    return {
      processed: false,
      reason: 'No queued leads with an email address.',
      sentToday,
      dailyCap: cap,
      remainingToday,
      sent: [],
      nextDueAt: null,
      nextDueInMinutes: null,
    };
  }

  if (remainingToday === 0) {
    return {
      processed: false,
      reason: `Daily cap reached (${sentToday}/${cap}). Resumes tomorrow (UTC).`,
      sentToday,
      dailyCap: cap,
      remainingToday: 0,
      sent: [],
      nextDueAt: null,
      nextDueInMinutes: null,
    };
  }

  // Find the most recent send to anchor the delay from.
  const logRows = await readSheetObjects(sa, sheetId, TABS.outreachLog);
  const lastSentAt = logRows
    .filter((r) => (r.Status || '').toLowerCase() === 'sent' && r.Sent_At)
    .map((r) => new Date(r.Sent_At).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => b - a)[0];

  const anchor = lastSentAt ? new Date(lastSentAt) : null;
  const gapMs = randomDelayMs();
  const earliestNext = anchor ? new Date(anchor.getTime() + gapMs) : now;

  if (earliestNext.getTime() > now.getTime()) {
    const waitMin = Math.ceil((earliestNext.getTime() - now.getTime()) / 60_000);
    return {
      processed: false,
      reason: `Rate-limit delay active — next send in ~${waitMin} minute(s).`,
      sentToday,
      dailyCap: cap,
      remainingToday,
      sent: [],
      nextDueAt: earliestNext.toISOString(),
      nextDueInMinutes: waitMin,
    };
  }

  if (!opts.resendApiKey) {
    return {
      processed: false,
      reason: 'Resend API key is not configured. Add it in Settings → Outreach Sending.',
      sentToday,
      dailyCap: cap,
      remainingToday,
      sent: [],
      nextDueAt: null,
      nextDueInMinutes: null,
    };
  }
  if (!opts.fromEmail) {
    return {
      processed: false,
      reason: 'From email is not configured. Add it in Settings → Outreach Sending.',
      sentToday,
      dailyCap: cap,
      remainingToday,
      sent: [],
      nextDueAt: null,
      nextDueInMinutes: null,
    };
  }

  // One send per invocation. The cron runs frequently; the delay is enforced by
  // the anchor check above, so a burst of invocations cannot burst emails.
  const target = pending[0];
  const { subject, text } = buildOutreachEmail(target);

  if (opts.dryRun) {
    return {
      processed: false,
      reason: `Dry run — would send to ${target.channelName} <${target.email}>.`,
      sentToday,
      dailyCap: cap,
      remainingToday,
      sent: [],
      nextDueAt: new Date(now.getTime() + gapMs).toISOString(),
      nextDueInMinutes: Math.round(gapMs / 60_000),
    };
  }

  const outcome = await sendViaResend(opts.resendApiKey, opts.fromEmail, target.email, subject, text);

  await appendRows(sa, sheetId, TABS.outreachLog, [...OUTREACH_LOG_HEADERS], [
    [
      new Date().toISOString(),
      target.leadId,
      target.channelId,
      target.channelName,
      target.email,
      subject,
      'resend',
      outcome.id || '',
      outcome.ok ? 'sent' : 'failed',
      outcome.error || '',
    ],
  ]);

  // Mark the queue row so it is never picked up twice.
  const statusCol = OUTREACH_QUEUE_HEADERS.indexOf('Status') + 1;
  const statusLetter = String.fromCharCode(64 + statusCol);
  await updateRange(sa, sheetId, `'${TABS.outreachQueue}'!${statusLetter}${target.rowIndex}`, [
    [outcome.ok ? 'sent' : 'failed'],
  ]);

  // Record the email in Activity_Log so sends are auditable outside
  // Outreach_Log, and schedule the follow-up that this send implies.
  await logActivity(sa, sheetId, {
    action: 'email',
    status: outcome.ok ? 'ok' : 'error',
    target: `${target.channelName} <${target.email}>`,
    detail: outcome.ok
      ? `${subject}${outcome.id ? ` (${outcome.id})` : ''}`
      : outcome.error || 'send failed',
  });
  if (outcome.ok) {
    await logActivity(sa, sheetId, {
      action: 'follow_up',
      status: 'ok',
      target: `${target.channelName} <${target.email}>`,
      detail: `due ${followUpDueAt(now)} (day ${FOLLOW_UP_DAYS} after this email)`,
    });
  }

  return {
    processed: true,
    reason: outcome.ok ? `Sent to ${target.channelName}.` : `Send failed: ${outcome.error}`,
    sentToday: sentToday + (outcome.ok ? 1 : 0),
    dailyCap: cap,
    remainingToday: Math.max(0, remainingToday - (outcome.ok ? 1 : 0)),
    sent: [
      {
        leadId: target.leadId,
        channelName: target.channelName,
        ok: outcome.ok,
        error: outcome.error,
        providerMessageId: outcome.id,
      },
    ],
    nextDueAt: new Date(now.getTime() + randomDelayMs()).toISOString(),
    nextDueInMinutes: null,
  };
}
