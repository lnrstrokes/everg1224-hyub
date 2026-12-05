import { analyzeLastThreeUploads, type LastThreeVideo } from '../api/index.ts';

const mk = (views: number | null, i: number): LastThreeVideo => ({
  videoId: `vid${i}0000000`,
  title: `Video ${i}`,
  url: `https://www.youtube.com/watch?v=vid${i}0000000`,
  publishedAt: '2026-11-01T00:00:00Z',
  daysSincePublished: 30,
  views,
  likes: views ? Math.round(views * 0.03) : null,
  comments: views ? Math.round(views * 0.002) : null,
  engagementRatePct: views ? 3.2 : null,
  fetchedAtUtc: '2026-12-05T00:00:00Z',
  source: 'test',
});

const cases: Array<[string, LastThreeVideo[], string, number]> = [
  ['all three strong', [mk(100000, 1), mk(90000, 2), mk(110000, 3)], 'consistent', 6],
  ['two strong one weak', [mk(100000, 1), mk(90000, 2), mk(1000, 3)], 'mixed', 2],
  ['one viral two dead', [mk(1000000, 1), mk(500, 2), mk(400, 3)], 'single_video_dependent', -6],
  ['only two uploads', [mk(100000, 1), mk(90000, 2)], 'insufficient_data', 0],
  ['no uploads', [], 'insufficient_data', 0],
  ['hidden stats', [mk(null, 1), mk(null, 2), mk(null, 3)], 'insufficient_data', 0],
];

let failures = 0;
for (const [name, videos, expected, expectedAdj] of cases) {
  const r = analyzeLastThreeUploads(videos);
  const pass = r.consistency === expected && r.scoreAdjustment === expectedAdj;
  if (!pass) failures++;
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(22)} -> ${r.consistency} (adj ${r.scoreAdjustment}) status=${r.status}`
  );
  if (!pass) console.log(`      expected ${expected} (adj ${expectedAdj})`);
}

// Missing values must be null, never 0.
const hidden = analyzeLastThreeUploads([mk(null, 1), mk(null, 2), mk(null, 3)]);
const nullOk = hidden.totalViews === null && hidden.medianViews === null && hidden.topVideoSharePct === null;
console.log(`${nullOk ? 'PASS' : 'FAIL'}  missing values are null, not 0`);
if (!nullOk) failures++;

// A channel is never dropped: every case returns a record.
const alwaysReturns = cases.every(([, v]) => analyzeLastThreeUploads(v) !== undefined);
console.log(`${alwaysReturns ? 'PASS' : 'FAIL'}  analysis always returns a record (never filters)`);
if (!alwaysReturns) failures++;

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
