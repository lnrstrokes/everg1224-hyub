/**
 * Verifies the saved-search library contract:
 *   1. Same configuration on the same day collapses to ONE entry.
 *   2. Same configuration on a different day is a separate entry.
 *   3. Different configuration on the same day is a separate entry.
 *   4. Local query returns matches with no network call.
 *
 * Run: npx tsx scripts/verify-saved-searches.ts
 */
import {
  saveSearchSnapshot,
  savedSearchId,
  querySavedSearches,
  type SavedSearch,
} from '../src/utils/persistence';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`PASS  ${name}`);
  else {
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
    failures++;
  }
}

const base = {
  query: 'claude ai review',
  order: 'relevance',
  regionCode: '',
  dateWindow: 'all',
  maxResults: 50,
  channelsFound: 2,
  videosFound: 3,
  leads: [{ channelName: 'No Code MBA', handle: '@nocodemba', niche: 'claude ai review' }],
  mentions: [{ channelName: 'No Code MBA', videoTitle: 'Claude Duet Review', brand: 'Claude' }],
};

const day1 = new Date('2026-12-08T10:00:00Z');
const day1Later = new Date('2026-12-08T18:30:00Z');
const day2 = new Date('2026-12-09T09:00:00Z');

let rows: SavedSearch[] = [];

// 1. Same config, same day, twice -> one entry.
rows = saveSearchSnapshot(rows, base, day1);
rows = saveSearchSnapshot(rows, base, day1Later);
check('same config same day collapses to one entry', rows.length === 1, `got ${rows.length}`);
check('collapsed entry keeps the later timestamp', rows[0].savedAt === day1Later.toISOString());

// 2. Same config, next day -> second entry.
rows = saveSearchSnapshot(rows, base, day2);
check('same config next day is a separate entry', rows.length === 2, `got ${rows.length}`);

// 3. Different config, same day -> separate entry.
rows = saveSearchSnapshot(rows, { ...base, query: 'best ai tools' }, day2);
check('different config same day is a separate entry', rows.length === 3, `got ${rows.length}`);

// 4. Ids are stable and date-scoped.
check(
  'id is config+date scoped',
  savedSearchId(base, day1) === savedSearchId(base, day1Later) &&
    savedSearchId(base, day1) !== savedSearchId(base, day2)
);

// 5. Local query, no network.
// All three entries carry the same leads snapshot (the third only changes the
// query string), so a channel-name match legitimately hits all three.
const byChannel = querySavedSearches(rows, 'no code');
check('local query matches channel name', byChannel.length === 3, `got ${byChannel.length}`);
check('local query reports matched leads', byChannel[0].matchedLeads === 1);

const byBrand = querySavedSearches(rows, 'claude');
check('local query matches brand/query text', byBrand.length >= 2, `got ${byBrand.length}`);

const none = querySavedSearches(rows, 'zzz-no-such-thing');
check('local query returns nothing for a miss', none.length === 0, `got ${none.length}`);

const all = querySavedSearches(rows, '');
check('empty term returns the whole library', all.length === 3, `got ${all.length}`);

console.log('');
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
