/**
 * Durable client-side persistence for search history and reports.
 *
 * WHY THIS EXISTS
 * The app previously kept its working state in three separate localStorage keys
 * written by three independent `useEffect` hooks in App.tsx. That had two
 * failure modes that both look like "a refresh lost my data":
 *
 *   1. The write effects run on every state change, including the very first
 *      render. If a read failed (quota, corrupt JSON, a private-mode browser
 *      that throws on access) the initialiser returned `[]`, and the effect
 *      then wrote that empty array straight back over the good stored value.
 *      One bad read permanently destroyed the data.
 *
 *   2. There was no search history at all. `lastQuery` lived only in React
 *      state, so a reload always came back to an empty search box.
 *
 * This module fixes both: reads never write, writes are guarded and verified,
 * and a corrupt payload is quarantined instead of being overwritten.
 *
 * STORAGE CHOICE
 * localStorage, not IndexedDB. The payloads are small (a report is a markdown
 * string plus its rows), the reads must be synchronous during the first render
 * so the UI does not flash empty, and the service worker never touches
 * localStorage — so the SW cache strategy cannot wipe or stale-overwrite it.
 */

const HISTORY_KEY = 'evergreen_search_history_v1';
const REPORTS_KEY = 'evergreen_saved_reports_v2';
const ARCHIVE_KEY = 'evergreen_archived_reports_v1';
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
}

function storageAvailable(): boolean {
  try {
    const probe = '__evergreen_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads and parses a key. On a parse failure the raw value is copied to a
 * quarantine key before returning the fallback, so a corrupt payload is
 * preserved for inspection rather than silently destroyed by the next write.
 */
function readJson<T>(key: string, fallback: T): T {
  if (!storageAvailable()) return fallback;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
  } catch {
    return fallback;
  }
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch {
    try {
      window.localStorage.setItem(`${QUARANTINE_PREFIX}${key}_${Date.now()}`, raw);
    } catch {
      /* quarantine is best-effort; never block the app on it */
    }
    return fallback;
  }
}

/**
 * Writes a value and verifies it round-trips. Returns false when the write did
 * not stick (quota exceeded, storage disabled) so the caller can surface it
 * instead of pretending the data is safe.
 */
function writeJson(key: string, value: unknown): boolean {
  if (!storageAvailable()) return false;
  try {
    const serialised = JSON.stringify(value);
    window.localStorage.setItem(key, serialised);
    // Verify: a quota error can be swallowed by some browsers on setItem.
    return window.localStorage.getItem(key) === serialised;
  } catch {
    return false;
  }
}

// --- Search history -------------------------------------------------------

export function loadSearchHistory(): SearchHistoryEntry[] {
  const rows = readJson<SearchHistoryEntry[]>(HISTORY_KEY, []);
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (r) => r && typeof r.query === 'string' && typeof r.id === 'string'
  );
}

export function saveSearchHistory(rows: SearchHistoryEntry[]): boolean {
  return writeJson(HISTORY_KEY, rows.slice(0, MAX_HISTORY_ENTRIES));
}

/**
 * Records a completed search. Re-running the same configuration bumps its
 * timestamp and count instead of appending a duplicate row, so the history
 * stays a list of distinct searches rather than a log of every click.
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

  // Most recent first, capped.
  return next
    .sort((a, b) => (a.lastRunAt < b.lastRunAt ? 1 : -1))
    .slice(0, MAX_HISTORY_ENTRIES);
}

export function clearSearchHistory(): boolean {
  return writeJson(HISTORY_KEY, []);
}

// --- Reports --------------------------------------------------------------

/**
 * Reports are never hard-deleted. `delete` moves a report into the archive;
 * the archive is append-only from the UI's point of view and has no removal
 * path. Both lists are persisted separately so an archive write can never
 * clobber the live list.
 */
export function loadReports<T>(): T[] {
  const rows = readJson<T[]>(REPORTS_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export function saveReports<T>(rows: T[]): boolean {
  return writeJson(REPORTS_KEY, rows);
}

export function loadArchivedReports<T>(): T[] {
  const rows = readJson<T[]>(ARCHIVE_KEY, []);
  return Array.isArray(rows) ? rows : [];
}

export function saveArchivedReports<T>(rows: T[]): boolean {
  return writeJson(ARCHIVE_KEY, rows);
}

/** Storage keys, exported so the Drive backup can name what it is sending. */
export const STORAGE_KEYS = {
  history: HISTORY_KEY,
  reports: REPORTS_KEY,
  archive: ARCHIVE_KEY,
} as const;

/**
 * Guarded write for callers that manage their own key (leads, mentions).
 * Never throws: a quota error inside a React effect would otherwise take the
 * whole render down, and the user would lose the screen as well as the write.
 */
export function writeJsonSafe(key: string, value: unknown): boolean {
  return writeJson(key, value);
}
