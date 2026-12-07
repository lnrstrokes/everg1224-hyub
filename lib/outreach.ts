/**
 * Approved contacts store.
 *
 * The email-outreach engine was removed: sending (Resend, the daily cap, the
 * randomised gaps and the cron drain) now lives in a separate PWA that consumes
 * the CSV exported from the Leads tab.
 *
 * What remains here is the small amount of data access this app still needs:
 * reading the approved rows and deleting one. Nothing in this file sends mail.
 */

import {
  readSheetObjects,
  deleteSheetRow,
} from './google-sheets.js';
import type { ServiceAccount } from './google-sheets.js';
import { TABS } from './ai-tools.js';

export interface QueueRow {
  rowIndex: number;
  leadId: string;
  channelId: string;
  channelName: string;
  email: string;
  phone: string;
  whatsappLink: string;
  videoTitle: string;
  videoUrl: string;
  lastThreeTotalViews: number;
  status: string;
  approvedAt: string;
}

/** Legacy statuses from the removed send engine are still "approved". */
function normalizeStatus(raw: string): string {
  const s = (raw || '').toLowerCase().trim();
  if (!s || s === 'queued' || s === 'comment' || s === 'sent' || s === 'failed') return 'approved';
  return s;
}

export async function readQueue(sa: ServiceAccount, sheetId: string): Promise<QueueRow[]> {
  const rows = await readSheetObjects(sa, sheetId, TABS.outreachQueue);
  return rows.map((r, i) => ({
    rowIndex: i + 2, // +1 header, +1 for 1-based
    leadId: r.Lead_ID || '',
    channelId: r.Channel_ID || '',
    channelName: r.Channel_Name || '',
    email: r.Email || '',
    phone: r.Phone || '',
    whatsappLink: r.WhatsApp_Link || '',
    videoTitle: r.Video_Title || '',
    videoUrl: r.Video_URL || '',
    lastThreeTotalViews: Number(r.Last_3_Total_Views) || 0,
    status: normalizeStatus(r.Status || ''),
    approvedAt: r.Approved_At || '',
  }));
}

/** Removes one approved lead from the Outreach_Queue tab. False if not found. */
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
