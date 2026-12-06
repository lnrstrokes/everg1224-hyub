/**
 * Consistency assertion test for the canonical report model.
 *
 * Proves three things:
 *  1. A well-formed report passes assertCanonicalConsistency().
 *  2. A deliberately introduced mismatch is CAUGHT (the assertion fails loudly).
 *  3. The card, executive summary and body all render from one object.
 *
 * Run: npx tsx scripts/test-canonical.ts
 */
import {
  buildCanonicalReport,
  assertCanonicalConsistency,
  renderReportMarkdown,
  ReportConsistencyError,
  type CanonicalMention,
} from '../src/report/canonical.js';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// --- Fixture: 13 clean videos on 1 channel + 26 clean on 17 channels --------
// This is the exact shape from the bug report: 39 clean videos, 18 channel
// rows, but only 17 DISTINCT channels because one channel holds 13 of them.
const mentions: CanonicalMention[] = [];

// Channel A: 13 clean videos (the concentration case)
for (let i = 0; i < 13; i++) {
  mentions.push({
    videoId: `A${String(i).padStart(10, '0')}`,
    channelId: 'UC_A',
    channelName: 'TechBurner Shorts',
    videoTitle: `A video ${i}`,
    viewCount: 1000 + i,
    daysSincePublished: 200,
    publishedAt: '2026-05-01',
    signal: 'unsponsored',
  });
}

// 17 other channels, 26 clean videos spread across them
for (let c = 0; c < 17; c++) {
  const n = c < 9 ? 2 : 1; // 9*2 + 8*1 = 26
  for (let i = 0; i < n; i++) {
    mentions.push({
      videoId: `B${c}${String(i).padStart(9, '0')}`,
      channelId: `UC_B${c}`,
      channelName: `Channel ${c}`,
      videoTitle: `B video ${c}-${i}`,
      viewCount: 500 + c * 10 + i,
      daysSincePublished: 30,
      publishedAt: '2026-11-01',
      signal: 'unsponsored',
    });
  }
}

// TechBurner Shorts must be a MONETIZED channel for the reported 13/26 split
// to hold: 13 clean videos sit on a channel that also runs a sponsorship.
mentions.push({
  videoId: 'C0000000001',
  channelId: 'UC_A',
  channelName: 'TechBurner Shorts',
  videoTitle: 'Sponsored one',
  viewCount: 9000,
  daysSincePublished: 10,
  publishedAt: '2026-11-26',
  signal: 'sponsored_video',
  brand: 'HubSpot',
});
mentions.push({
  videoId: 'C0000000002',
  channelId: 'UC_D',
  channelName: 'Runway Fan',
  videoTitle: 'Affiliate one',
  viewCount: 4000,
  daysSincePublished: 20,
  publishedAt: '2026-11-16',
  signal: 'affiliate',
  brand: 'Runwayml',
});

const report = buildCanonicalReport({
  mentions,
  leads: [],
  query: 'ai tools',
  reportTitle: 'AI Tools Audit',
  capturedAtUtc: '2026-12-06 06:00 UTC',
  reportVersion: 'v1',
});

console.log('\n=== 1. Well-formed report passes ===');
try {
  assertCanonicalConsistency(report);
  check('assertCanonicalConsistency passes on a valid report', true);
} catch (e: any) {
  check('assertCanonicalConsistency passes on a valid report', false, e.message);
}

console.log('\n=== 2. The reported contradiction is resolved ===');
check('clean videos = 39', report.card.cleanVideos === 39, `got ${report.card.cleanVideos}`);
check(
  'clean split = 13 monetized + 26 untapped',
  report.cleanSplit.monetized.videos === 13 && report.cleanSplit.untapped.videos === 26,
  `got ${report.cleanSplit.monetized.videos} + ${report.cleanSplit.untapped.videos}`
);
check(
  'monetized clean channels = 1',
  report.cleanSplit.monetized.channels === 1,
  `got ${report.cleanSplit.monetized.channels}`
);
check(
  'untapped clean channels = 17 (not 18)',
  report.cleanSplit.untapped.channels === 17,
  `got ${report.cleanSplit.untapped.channels}`
);
check(
  'card and body agree on clean count',
  report.card.cleanVideos === report.buckets.find((b) => b.key === 'unsponsored')!.videos
);
check(
  'card label does not claim cross-niche',
  !/cross-niche/i.test(report.card.label),
  report.card.label
);

console.log('\n=== 3. Deliberately introduced mismatch is CAUGHT ===');

// 3a. Card count disagrees with body
const badCard = JSON.parse(JSON.stringify(report));
badCard.card.cleanVideos = 40; // body says 39
try {
  assertCanonicalConsistency(badCard);
  check('card/body mismatch is caught', false, 'assertion did NOT throw');
} catch (e: any) {
  check(
    'card/body mismatch is caught',
    e instanceof ReportConsistencyError && /card\.cleanVideos/.test(e.message),
    e.message
  );
}

// 3b. Bucket sum does not equal stated total
const badBucket = JSON.parse(JSON.stringify(report));
badBucket.totals.videos = 999;
try {
  assertCanonicalConsistency(badBucket);
  check('bucket-sum mismatch is caught', false, 'assertion did NOT throw');
} catch (e: any) {
  check(
    'bucket-sum mismatch is caught',
    e instanceof ReportConsistencyError && /Bucket video sum/.test(e.message),
    e.message
  );
}

// 3c. Channel count disagrees with distinct-channel count
const badChannels = JSON.parse(JSON.stringify(report));
badChannels.cleanSplit.untapped.channels = 18; // real distinct = 17
try {
  assertCanonicalConsistency(badChannels);
  check('channel-count mismatch is caught', false, 'assertion did NOT throw');
} catch (e: any) {
  check(
    'channel-count mismatch is caught',
    e instanceof ReportConsistencyError && /channel count/.test(e.message),
    e.message
  );
}

// 3d. Card label claims cross-niche
const badLabel = JSON.parse(JSON.stringify(report));
badLabel.card.label = 'AI TOOLS · CROSS-NICHE ARBITRAGE AUDIT';
try {
  assertCanonicalConsistency(badLabel);
  check('cross-niche label claim is caught', false, 'assertion did NOT throw');
} catch (e: any) {
  check(
    'cross-niche label claim is caught',
    e instanceof ReportConsistencyError && /cross-niche/i.test(e.message),
    e.message
  );
}

// 3e. Outreach diverges from report clean set
const badOutreach = JSON.parse(JSON.stringify(report));
badOutreach.outreachLeads = badOutreach.outreachLeads.slice(0, 5);
try {
  assertCanonicalConsistency(badOutreach);
  check('outreach/report divergence is caught', false, 'assertion did NOT throw');
} catch (e: any) {
  check(
    'outreach/report divergence is caught',
    e instanceof ReportConsistencyError && /Outreach clean leads/.test(e.message),
    e.message
  );
}

console.log('\n=== 4. Card, summary and body render from one object ===');
const md = renderReportMarkdown(report);
check(
  'body states the same clean count as the card',
  md.includes(`${report.card.cleanVideos} Clean Videos`) ||
    md.includes(`${report.card.cleanVideos} videos`),
  'clean count not found in body'
);
check(
  'body states 1 monetized channel',
  md.includes('13 videos on 1 monetized channel'),
  'monetized split line missing'
);
check(
  'body states 17 untapped channels',
  md.includes('26 videos on 17 untapped channel'),
  'untapped split line missing'
);
check(
  'executive summary is the canonical one',
  md.includes(report.executiveSummary.slice(0, 60)),
  'exec summary not rendered from canonical'
);
check(
  'concentration formula printed inline',
  md.includes('÷') && md.includes('total snapshot views'),
  'formula missing'
);

console.log('\n=== 5. Velocity reconciliation executes ===');
const velMentions: CanonicalMention[] = [
  {
    videoId: 'V0000000001',
    channelName: 'TechBurner Shorts',
    videoTitle: 'v',
    viewCount: 3407 * 100,
    daysSincePublished: 100,
    publishedAt: '2026-08-28',
    signal: 'unsponsored',
    // stored 3,315 vs expected 3,407 = +2.8% drift
    ...({ dailyViews: 3315 } as any),
  },
];
const velReport = buildCanonicalReport({
  mentions: velMentions,
  capturedAtUtc: '2026-12-06 06:00 UTC',
});
check(
  'velocity breach is replaced and logged',
  velReport.velocityCorrections.length === 1 &&
    /3,315/.test(velReport.velocityCorrections[0]) &&
    /3,407/.test(velReport.velocityCorrections[0]),
  JSON.stringify(velReport.velocityCorrections)
);

console.log('\n=== 6. Brand verification ===');
const runway = report.brands.unverified.find((b) => /runway/i.test(b.brand));
check('Runwayml is marked unverified', Boolean(runway), 'not found in unverified');
const hubspot = report.brands.verified.find((b) => /hubspot/i.test(b.brand));
check('HubSpot is verified with evidence', Boolean(hubspot?.evidence), 'no evidence');

console.log('\n=== 7. Appendix formatting ===');
const pipeMentions: CanonicalMention[] = [
  {
    videoId: 'P0000000001',
    channelName: 'Raw | Talks',
    videoTitle: 'p',
    viewCount: 100,
    daysSincePublished: 363,
    publishedAt: '2025-12-08',
    signal: 'unsponsored',
  },
];
const pipeReport = buildCanonicalReport({
  mentions: pipeMentions,
  capturedAtUtc: '2026-12-06 06:00 UTC',
});
const pipeMd = renderReportMarkdown(pipeReport);
check('pipe in channel name is escaped', pipeMd.includes('Raw \\| Talks'), 'pipe not escaped');
check(
  '363-day-old video is labelled evergreen',
  pipeReport.appendix[0].evergreen === true,
  `age=${pipeReport.appendix[0].ageDays}`
);

console.log('\n=== 8. Pinned video list ===');
const pinned = report.pinnedVideoIds;
const rerun = buildCanonicalReport({
  mentions: mentions.slice(0, 5), // a different, smaller input
  capturedAtUtc: '2026-12-06 07:00 UTC',
  pinnedVideoIds: pinned,
  recapture: false,
});
check(
  're-run reuses the pinned list (not a fresh sample)',
  rerun.pinnedVideoIds.length === pinned.length,
  `${rerun.pinnedVideoIds.length} vs ${pinned.length}`
);
const recaptured = buildCanonicalReport({
  mentions: mentions.slice(0, 5),
  capturedAtUtc: '2026-12-06 07:00 UTC',
  pinnedVideoIds: pinned,
  recapture: true,
});
check(
  'explicit re-capture takes the new list',
  recaptured.pinnedVideoIds.length === 5,
  `${recaptured.pinnedVideoIds.length}`
);

console.log(`\n${'='.repeat(50)}`);
console.log(`RESULT: ${pass} passed, ${fail} failed`);
console.log('='.repeat(50));
if (fail > 0) process.exit(1);
