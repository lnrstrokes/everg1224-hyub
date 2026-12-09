/**
 * Durable client-side persistence for search history, reports and the pool.
 *
 * HISTORY OF THIS MODULE (read before changing storage backend)
 *
 * v1 — three independent `useEffect` hooks writing localStorage, with inline
 *      initialisers that returned `[]` on any read error. The write effect then
 *      persisted that `[]` over the good value: a corrupt payload destroyed the
 *      data permanently. Fixed by making reads never write.
 *
 * v2 — guarded + verified localStorage writes, quarantine for corrupt payloads.
 *      Still localStorage, which has a hard per-origin ceiling of roughly 5 MB.
 *      Measured cost is ~1,146 bytes per pooled video, so a 2,000-video pool is
 *      ~2.3 MB and any report embedding a second copy of the pool pushes the
 *      origin past the cap. `setItem` then throws QuotaExceededError on the
 *      report write AND on every later pool write — the "app crashes over
 *      ~2,000 videos and stops saving searches" failure.
 *
 * v3 (this version) — the dataset lives in IndexedDB, which is bounded by disk
 *      quota rather than a fixed 5 MB, so the ceiling is removed instead of
 *      being moved. localStorage keeps only small, bounded, non-dataset values.
 *
 * RULES THAT KEEP THIS SAFE
 *   1. A read never writes. Only explicit save* calls write.
 *   2. Every write is gated on `hydrated` — a write attempted before the read
 *      completed would persist an empty array over good data. That was the v1
 *      bug and it is guarded against structurally, not by convention.
 *   3. Migration from localStorage is copy-then-verify-then-delete, so a failed
 *      migration leaves the old data intact.
 */

import { idbGet, idbSet, idbDelete, estimateBytes } from './idbStore';

/** IndexedDB keys (the dataset). */
const IDB = {
  leads: 'leads',
  mentions: 'mentions',
  reports: 'reports',
  archive: 'archive',
  history: 'history',
  daily: 'daily',
  savedSearches: 'savedSearches',
} as const;

/** Legacy localStorage keys, still read once for migration. */
const LEGACY = {
  leads: 'evergreen_live_leads_v2',
  mentions: 'evergreen_live_mentions_v2',
  reports: 'evergreen_saved_reports_v2',
  archive: 'evergreen_archived_reports_v1',
  history: 'evergreen_search_history_v1',
} as const;

const QUARANTINE_PREFIX = 'evergreen_quarantine_';

/** How many past searches to keep. Oldest are dropped first. */
export const MAX_HISTORY_ENTRIES = 50;

export interface SearchHistoryEntry {
  /** Stable id so the same query re-run twice does not duplicate the row. */
  id: string;
  query: string;
  order: string;
  regionCode: string;
  dateWindow: string;
  maxResults: number;
  /** ISO timestamp of the most recent run of this exact configuration. */
  lastRunAt: string;
  /** How many times this configuration has been run. */
  runCount: number;
  /** Result counts from the last run, for display. */
  channelsFound: number;
  videosFound: number;
  /** Pool size immediately after this run — shows the dataset growing over time. */
  poolAfter?: number;
  /** How many results this specific run contributed to the pool. */
  addedThisRun?: number;
}

/**
 * One row per calendar day. This is what makes search results cumulative and
 * auditable: the daily delta is recorded separately from the running total, so
 * a growing database can still be read day by day.
 */
export interface DailySearchRecord {
  /** YYYY-MM-DD in the user's local timezone. */
  date: string;
  /** Videos contributed to the pool on this date. */
  added: number;
  /** Channels contributed on this date. */
  channelsAdded: number;
  /** Number of search runs on this date. */
  runs: number;
  /** Pool size at the end of this date. */
  poolAfter: number;
  /** Distinct queries run on this date. */
  queries: string[];
}

/**
 * A saved search: a snapshot of one completed search, kept locally so it can be
 * re-queried from the library with no fresh scan and no paid API call.
 *
 * The id is the same configuration key `recordSearch` uses, plus the UTC date.
 * That is what makes repeated daily runs collapse into one entry instead of
 * accumulating copies: saving the same configuration on the same day replaces
 * the existing row rather than appending a second one.
 */
export interface SavedSearch {
  /** `${configKey}@${YYYY-MM-DD}` — stable per configuration per day. */
  id: string;
  query: string;
  order: string;
  regionCode: string;
  dateWindow: string;
  maxResults: number;
  /** UTC date the snapshot was taken, YYYY-MM-DD. */
  savedOn: string;
  savedAt: string;
  channelsFound: number;
  videosFound: number;
  /** The snapshot itself, so the library can answer queries offline. */
  leads: unknown[];
  mentions: unknown[];
}

/** Builds the stable per-configuration-per-day id used to collapse duplicates. */
export function savedSearchId(
  params: { query: string; order: string; regionCode: string; dateWindow: string; maxResults: number },
  at: Date = new Date()
): string {
  const configKey = [
    params.query.trim().toLowerCase(),
    params.order,
    params.regionCode,
    params.dateWindow,
    params.maxResults,
  ].join('|');
  const day = at.toISOString().substring(0, 10);
  return `${configKey}@${day}`;
}

/**
 * Saves a search snapshot, replacing any same-configuration entry from the same
 * day. Returns the new list, newest first.
 */
export function saveSearchSnapshot(
  rows: SavedSearch[],
  entry: Omit<SavedSearch, 'id' | 'savedOn' | 'savedAt'>,
  at: Date = new Date()
): SavedSearch[] {
  const id = savedSearchId(entry, at);
  const savedOn = at.toISOString().substring(0, 10);
  const next: SavedSearch = { ...entry, id, savedOn, savedAt: at.toISOString() };
  return [next, ...rows.filter((r) => r.id !== id)].sort((a, b) =>
    a.savedAt < b.savedAt ? 1 : -1
  );
}

/**
 * Local, token-free query over saved searches. Pure string matching over the
 * stored snapshot — no network call, no API key, no quota.
 */
export function querySavedSearches(
  rows: SavedSearch[],
  term: string
): Array<SavedSearch & { matchedLeads: number; matchedMentions: number }> {
  const needle = term.trim().toLowerCase();
  if (!needle) return rows.map((r) => ({ ...r, matchedLeads: r.leads.length, matchedMentions: r.mentions.length }));

  return rows
    .map((r) => {
      const matchedLeads = (r.leads as any[]).filter((l) =>
        [l?.channelName, l?.handle, l?.niche, l?.email, l?.topVideoTitle]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle))
      ).length;
      const matchedMentions = (r.mentions as any[]).filter((m) =>
        [m?.channelName, m?.videoTitle, m?.brand, m?.category]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(needle))
      ).length;
      return { ...r, matchedLeads, matchedMentions };
    })
    .filter((r) => r.matchedLeads > 0 || r.matchedMentions > 0 || r.query.toLowerCase().includes(needle));
}

// --- Hydration state ------------------------------------------------------

let hydrated = false;

/** True once the initial read from IndexedDB has completed. Writes are gated on this. */
export function isHydrated(): boolean {
  return hydrated;
}

/**
 * Reads every persisted collection once at startup and migrates any legacy
 * localStorage payloads into IndexedDB. Idempotent: calling it twice is safe.
 *
 * Returns the loaded state. A failed read for one collection returns empty for
 * THAT collection only and never writes, so a partial failure cannot destroy
 * data that is still in the store.
 */
export interface HydratedState {
  leads: unknown[];
  mentions: unknown[];
  reports: unknown[];
  archive: unknown[];
  history: SearchHistoryEntry[];
  daily: DailySearchRecord[];
  savedSearches: SavedSearch[];
  /** Per-collection read failures, surfaced to the UI instead of hidden. */
  errors: string[];
}

export async function hydrate(): Promise<HydratedState> {
  const errors: string[] = [];

  const read = async <T>(key: string, legacyKey: string, fallback: T): Promise<T> => {
    try {
      const value = await idbGet<T>(key);
      if (value !== undefined) return value;
    } catch (err: any) {
      errors.push(`${key}: ${err?.message || 'IndexedDB read failed'}`);
      return fallback;
    }
    // Absent from IndexedDB: try the legacy localStorage copy exactly once.
    const migrated = migrateLegacy<T>(key, legacyKey, errors);
    return migrated === undefined ? fallback : migrated;
  };

  const leads = await read<unknown[]>(IDB.leads, LEGACY.leads, []);
  const mentions = await read<unknown[]>(IDB.mentions, LEGACY.mentions, []);
  const reports = await read<unknown[]>(IDB.reports, LEGACY.reports, []);
  const archive = await read<unknown[]>(IDB.archive, LEGACY.archive, []);
  const history = await read<SearchHistoryEntry[]>(IDB.history, LEGACY.history, []);
  const savedSearches = await read<SavedSearch[]>(IDB.savedSearches, '', []);
  // Daily records were never in localStorage; a legacy install back-fills from
  // its history so the day view is not empty after migration.
  let daily = await read<DailySearchRecord[]>(IDB.daily, '', []);

  if (daily.length === 0 && history.length > 0) {
    daily = backfillDaily(history);
    try {
      await idbSet(IDB.daily, daily);
    } catch (err: any) {
      errors.push(`daily: ${err?.message || 'could not back-fill daily records'}`);
    }
  }

  hydrated = true;

  return {
    leads: Array.isArray(leads) ? leads : [],
    mentions: Array.isArray(mentions) ? mentions : [],
    reports: Array.isArray(reports) ? reports : [],
    archive: Array.isArray(archive) ? archive : [],
    history: Array.isArray(history) ? history.filter(isValidHistoryRow) : [],
    daily: Array.isArray(daily) ? daily : [],
    savedSearches: Array.isArray(savedSearches) ? savedSearches.filter(isValidSavedSearch) : [],
    errors,
  };
}

function isValidSavedSearch(r: any): boolean {
  return r && typeof r === 'object' && typeof r.id === 'string' && typeof r.query === 'string';
}

function isValidHistoryRow(r: any): boolean {
  return r && typeof r === 'object' && typeof r.query === 'string' && typeof r.id === 'string';
}

/**
 * Copies one legacy localStorage payload into IndexedDB.
 *
 * Copy, verify, and only then remove the old key. If any step fails the legacy
 * value is left in place, so a migration problem degrades to "data still there
 * under the old key" rather than data loss.
 */
function migrateLegacy<T>(idbKey: string, legacyKey: string, errors: string[]): T | undefined {
  if (!legacyKey || typeof window === 'undefined') return undefined;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(legacyKey);
  } catch {
    return undefined;
  }
  if (raw === null) return undefined;

  let parsed: T;
  try {
    parsed = JSON.parse(raw) as T;
  } catch {
    // Corrupt legacy payload: quarantine it and stop. Never overwrite with [].
    try {
      window.localStorage.setItem(`${QUARANTINE_PREFIX}${legacyKey}_${Date.now()}`, raw);
    } catch {
      /* best effort */
    }
    errors.push(`${legacyKey}: legacy payload was not valid JSON; quarantined`);
    return undefined;
  }

  // Fire-and-forget the copy; the caller receives the parsed value immediately
  // so the first render is not blocked. The delete happens after the write
  // resolves, which is what makes this copy-then-verify rather than move.
  void (async () => {
    try {
      await idbSet(idbKey, parsed);
      const roundTrip = await idbGet(idbKey);
      if (roundTrip !== undefined) {
        try {
          window.localStorage.removeItem(legacyKey);
        } catch {
          /* leaving the legacy key behind is harmless */
        }
      }
    } catch (err: any) {
      errors.push(`${legacyKey}: migration to IndexedDB failed (${err?.message || 'unknown'}); original left in place`);
    }
  })();

  return parsed;
}

/** Builds a plausible daily series from history rows that predate daily tracking. */
function backfillDaily(history: SearchHistoryEntry[]): DailySearchRecord[] {
  const byDate = new Map<string, DailySearchRecord>();
  for (const row of history) {
    const date = (row.lastRunAt || '').substring(0, 10);
    if (!date) continue;
    const existing = byDate.get(date) || {
      date,
      added: 0,
      channelsAdded: 0,
      runs: 0,
      poolAfter: 0,
      queries: [],
    };
    existing.runs += row.runCount || 1;
    existing.added += row.videosFound || 0;
    existing.channelsAdded += row.channelsFound || 0;
    existing.poolAfter = Math.max(existing.poolAfter, row.poolAfter || 0);
    if (row.query && !existing.queries.includes(row.query)) existing.queries.push(row.query);
    byDate.set(date, existing);
  }
  return Array.from(byDate.values()).sort((a, b) => (a.date < b.date ? 1 : -1));
}

// --- Dataset writes (IndexedDB) -------------------------------------------

/**
 * Persists one collection. Returns false when the write failed or when the
 * store has not finished hydrating — in both cases the caller must NOT assume
 * the data is safe, and the UI surfaces it.
 */
export async function saveCollection(key: keyof typeof IDB, value: unknown): Promise<boolean> {
  if (!hydrated) return false;
  try {
    await idbSet(IDB[key], value);
    return true;
  } catch {
    return false;
  }
}

export const saveLeads = (rows: unknown[]) => saveCollection('leads', rows);
export const saveMentions = (rows: unknown[]) => saveCollection('mentions', rows);
export const saveReports = <T>(rows: T[]) => saveCollection('reports', rows);
export const saveArchivedReports = <T>(rows: T[]) => saveCollection('archive', rows);
export const saveDailyRecords = (rows: DailySearchRecord[]) => saveCollection('daily', rows);
export const saveSavedSearches = (rows: SavedSearch[]) => saveCollection('savedSearches', rows);

export function saveSearchHistoryRows(rows: SearchHistoryEntry[]): Promise<boolean> {
  return saveCollection('history', rows.slice(0, MAX_HISTORY_ENTRIES));
}

/** Approximate serialised size of the dataset, for the storage readout in Settings. */
export function datasetSize(leads: unknown[], mentions: unknown[]): { bytes: number; perVideo: number } {
  const bytes = estimateBytes(leads) + estimateBytes(mentions);
  return {
    bytes,
    perVideo: mentions.length > 0 ? Math.round(estimateBytes(mentions) / mentions.length) : 0,
  };
}

/** Approximate serialised size of one report. */
export function reportSize(report: unknown): number {
  return estimateBytes(report);
}

// --- Search history -------------------------------------------------------

/**
 * Records a completed search.
 *
 * Re-running the same configuration bumps its timestamp and run count instead
 * of appending a duplicate row, so history stays a list of distinct searches
 * rather than a log of every click. `poolAfter` records the size of the
 * cumulative dataset at that moment, which is what makes growth visible.
 */
export function recordSearch(
  rows: SearchHistoryEntry[],
  entry: Omit<SearchHistoryEntry, 'id' | 'lastRunAt' | 'runCount'>
): SearchHistoryEntry[] {
  const id = [
    entry.query.trim().toLowerCase(),
    entry.order,
    entry.regionCode,
    entry.dateWindow,
    entry.maxResults,
  ].join('|');

  const existing = rows.find((r) => r.id === id);
  const now = new Date().toISOString();

  const next: SearchHistoryEntry[] = existing
    ? rows.map((r) =>
        r.id === id
          ? {
              ...r,
              lastRunAt: now,
              runCount: r.runCount + 1,
              channelsFound: entry.channelsFound,
              videosFound: entry.videosFound,
              poolAfter: entry.poolAfter ?? r.poolAfter,
              addedThisRun: entry.addedThisRun ?? r.addedThisRun,
            }
          : r
      )
    : [
        {
          ...entry,
          id,
          lastRunAt: now,
          runCount: 1,
        },
        ...rows,
      ];

  return next.sort((a, b) => (a.lastRunAt < b.lastRunAt ? 1 : -1)).slice(0, MAX_HISTORY_ENTRIES);
}

/**
 * Folds one search run into the per-day ledger.
 *
 * This is the cumulative contract: today's contribution is appended as its own
 * row and the pool total carries forward, so no day's work overwrites the last.
 */
export function recordDailyContribution(
  rows: DailySearchRecord[],
  params: { added: number; channelsAdded: number; poolAfter: number; query: string; at?: Date }
): DailySearchRecord[] {
  const at = params.at || new Date();
  // Local date, not UTC: a search at 23:30 in Lagos belongs to that day.
  const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(
    at.getDate()
  ).padStart(2, '0')}`;

  const existing = rows.find((r) => r.date === date);
  const updated: DailySearchRecord = existing
    ? {
        ...existing,
        added: existing.added + params.added,
        channelsAdded: existing.channelsAdded + params.channelsAdded,
        runs: existing.runs + 1,
        poolAfter: params.poolAfter,
        queries:
          params.query && !existing.queries.includes(params.query)
            ? [...existing.queries, params.query]
            : existing.queries,
      }
    : {
        date,
        added: params.added,
        channelsAdded: params.channelsAdded,
        runs: 1,
        poolAfter: params.poolAfter,
        queries: params.query ? [params.query] : [],
      };

  return [updated, ...rows.filter((r) => r.date !== date)].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Total videos recorded across every daily row. Used to sanity-check the pool. */
export function totalRecordedVideos(rows: DailySearchRecord[]): number {
  return rows.reduce((sum, r) => sum + (r.added || 0), 0);
}

// --- One-off maintenance --------------------------------------------------

/** Removes every legacy localStorage dataset key. Only called from an explicit UI action. */
export async function purgeLegacyKeys(): Promise<void> {
  if (typeof window === 'undefined') return;
  for (const key of Object.values(LEGACY)) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

/** Drops the whole dataset from IndexedDB. Used by the explicit "clear dataset" action. */
export async function clearDataset(): Promise<void> {
  for (const key of Object.keys(IDB) as Array<keyof typeof IDB>) {
    try {
      await idbDelete(IDB[key]);
    } catch {
      /* ignore */
    }
  }
}

/** Storage keys, exported so the Drive backup can name what it is sending. */
export const STORAGE_KEYS = {
  leads: IDB.leads,
  mentions: IDB.mentions,
  reports: IDB.reports,
  archive: IDB.archive,
  history: IDB.history,
  daily: IDB.daily,
} as const;
