/**
 * Activity log — one append-only tab that records every action the engine
 * takes, so searches, leads, outreach, emails and follow-ups are auditable
 * instead of only visible in the AI transcript.
 *
 * Logging is best-effort by design: it runs after the action it records and
 * never throws, because a log write must not fail a scan or an email.
 */

import { appendRows, type ServiceAccount } from './google-sheets.js';

export const ACTIVITY_LOG_TAB = 'Activity_Log';

export const ACTIVITY_LOG_HEADERS = [
  'Logged_At',
  'Action',
  'Status',
  'Target',
  'Detail',
] as const;

export type ActivityAction = 'search' | 'lead' | 'outreach' | 'email' | 'follow_up';
export type ActivityStatus = 'ok' | 'error';

export interface ActivityEntry {
  action: ActivityAction;
  status: ActivityStatus;
  /** Channel, keyword or recipient the entry is about. */
  target?: string;
  detail?: string;
}

/** Days after the first email that the follow-up is due. */
export const FOLLOW_UP_DAYS = 5;

/** When a follow-up for an email sent at `from` becomes due. */
export function followUpDueAt(from: Date): string {
  return new Date(from.getTime() + FOLLOW_UP_DAYS * 24 * 60 * 60_000).toISOString();
}

/** Appends one row to Activity_Log. Returns whether the row was written. */
export async function logActivity(
  sa: ServiceAccount | null | undefined,
  sheetId: string | null | undefined,
  entry: ActivityEntry
): Promise<boolean> {
  if (!sa || !sheetId) return false;
  try {
    await appendRows(sa, sheetId, ACTIVITY_LOG_TAB, [...ACTIVITY_LOG_HEADERS], [
      [
        new Date().toISOString(),
        entry.action,
        entry.status,
        entry.target || '',
        entry.detail || '',
      ],
    ]);
    return true;
  } catch {
    // A failed log write must never break the action it was recording.
    return false;
  }
}
