/**
 * Run-4 verification harness.
 *
 * Proves three things:
 *  1. The registry makes §2 and §3 agree — Runwayml/Wisprflow links are no
 *     longer counted as affiliate signals, so the headline re-derives.
 *  2. The assertion pass CATCHES a deliberately introduced §2↔§3 disagreement.
 *  3. The assertion pass CATCHES a pin violation.
 *
 * Run: node scripts/verify-run4.mjs
 */
import {
  buildCanonicalReport,
  assertCanonicalConsistency,
  resolveStoredSignal,
  classifyLead,
} from '../src/report/canonical.ts';
import { isAffiliateBrand, verifyBrandAffiliate } from '../src/report/brand-registry.ts';

let pass = 0;
let fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

// ---------------------------------------------------------------------------
// Fixture: the Run-4 shape. 50 videos, 26 channels.
// Dan Martell holds 2 affiliate links to Runwayml and Wisprflow.
// ---------------------------------------------------------------------------
const mentions = [];
let vid = 0;
const add = (channelName, signal, brand, views, days, title) => {
  mentions.push({
    videoId: `vid${String(++vid).padStart(3, '0')}`,
    channelName,
    videoTitle: title || `${channelName} video ${vid}`,
    viewCount: views,
    daysSincePublished: days,
    publishedAt: new Date(Date.now() - days * 86400000).toISOString(),
    signal,
    brand,
  });
};

// Dan Martell: 2 affiliate links (Runwayml + Wisprflow) + 1 clean
add('Dan Martell', 'affiliate', 'Runwayml', 439711, 40, 'I tried Runway');
add('Dan Martell', 'affiliate', 'Wisprflow', 214340, 60, 'Wispr Flow review');
add('Dan Martell', 'unsponsored', null, 120000, 20, 'My morning routine');

// Ishan Sharma: sponsored_video with NO brand (the 112,776 row)
add('Ishan Sharma', 'sponsored_video', 'Unattributed Commercial Signal', 112776, 30, 'Sponsored video');

// TechBurner: 13 clean videos on one channel
for (let i = 0; i < 13; i++) add('TechBurner', 'unsponsored', null, 50000 + i * 1000, 100 + i, `Tech ${i}`);

// 17 other channels, 1 clean video each
for (let c = 0; c < 17; c++) add(`Channel ${c}`, 'unsponsored', null, 20000 + c * 500, 200 + c, `Vid ${c}`);

// Intellipaat: ~363 days old, clean
add('Intellipaat', 'unsponsored', null, 90000, 363, 'Old course video');

// A verified affiliate brand (Hostinger) to prove the gate still passes real programs
add('Some Creator', 'affiliate', 'Hostinger', 80000, 50, 'Hostinger review');

const pinned = mentions.map((m) => m.videoId);

console.log('\n=== 1. Registry decisions ===');
check('Wispr Flow is a documented affiliate program', isAffiliateBrand('Wisprflow'));
check('Hostinger is a documented affiliate program', isAffiliateBrand('Hostinger'));
check('Runwayml has NO documented program', !isAffiliateBrand('Runwayml'));
check('Dokkio has NO documented program', !isAffiliateBrand('Dokkio'));
check('Runwayml verifies as unverified', verifyBrandAffiliate('Runwayml').verification === 'unverified');
check('Wisprflow verifies as verified', verifyBrandAffiliate('Wisprflow').verification === 'verified');

console.log('\n=== 2. Report built from the registry ===');
const report = buildCanonicalReport({
  mentions,
  leads: [],
  query: 'AI tools',
  reportTitle: 'AI tools',
  capturedAtUtc: '2026-12-06 06:00 UTC',
  reportVersion: 'v1',
  pinnedVideoIds: pinned,
});

const affiliateBucket = report.buckets.find((b) => b.key === 'affiliate');
const cleanBucket = report.buckets.find((b) => b.key === 'unsponsored');

// Wisprflow HAS a documented program, so its link legitimately counts.
// Runwayml does NOT, so its link must be demoted. Affiliate bucket = 2
// (Wisprflow + Hostinger), not 3.
check(
  'Runwayml link is demoted; Wisprflow + Hostinger still count',
  affiliateBucket.videos === 2,
  `affiliate bucket = ${affiliateBucket.videos} (expected 2: Wisprflow + Hostinger)`
);
check(
  'Runwayml is not in the affiliate brand table',
  !report.brands.verified.some((b) => /runway/i.test(b.brand))
);
// cleanSplit.monetized counts channels among CLEAN videos. Only Dan Martell
// has a clean video on a monetized channel (Some Creator has no clean video).
check(
  'Dan Martell stays monetized via Wisprflow (a real program)',
  report.cleanSplit.monetized.channels === 1 &&
    report.cleanSplit.monetized.channelNames.includes('Dan Martell'),
  `monetized clean channels = ${report.cleanSplit.monetized.channels} (${report.cleanSplit.monetized.channelNames.join(', ')})`
);
check(
  'Headline re-derives: 33 clean, 2 on monetized, 31 on untapped',
  report.cleanSplit.untapped.videos === 31 && report.cleanSplit.monetized.videos === 2,
  `untapped = ${report.cleanSplit.untapped.videos}, monetized = ${report.cleanSplit.monetized.videos}`
);
check(
  'Sponsored-unattributed row is separated, not in the affiliate gate',
  report.sponsoredUnattributed.length === 1 &&
    report.sponsoredUnattributed[0].channelName === 'Ishan Sharma'
);
check(
  'No unverified brand carries an affiliate signal',
  report.brands.unverified.every((b) => !b.signals.includes('affiliate'))
);
check(
  'Wisprflow appears as verified in §3',
  report.brands.verified.some((b) => /wispr/i.test(b.brand))
);
check(
  'Runwayml does NOT appear as verified in §3',
  !report.brands.verified.some((b) => /runway/i.test(b.brand))
);
check('Intellipaat is labelled evergreen (363 days)', report.appendix.find((r) => r.channelName === 'Intellipaat')?.evergreen === true);
check('Data gaps reconcile', report.dataGaps.channelsAnalysed + report.dataGaps.unanalysed.length === report.dataGaps.channelsInSample);
check('Channel ledger is populated', report.channelLedger.length > 0);
check('Spotlight has an evergreen example', report.spotlight.evergreen.length > 0);

console.log('\n=== 3. Clean report passes assertions ===');
let cleanPassed = true;
try {
  assertCanonicalConsistency(report);
} catch (e) {
  cleanPassed = false;
  console.log('  unexpected failures:', e.failures);
}
check('A consistent report passes', cleanPassed);

console.log('\n=== 4. Assertion CATCHES a §2↔§3 brand disagreement ===');
const tampered = JSON.parse(JSON.stringify(report));
// Force Wisprflow into the unverified table while it still carries an affiliate signal.
const wispr = tampered.brands.verified.find((b) => /wispr/i.test(b.brand));
if (wispr) {
  tampered.brands.verified = tampered.brands.verified.filter((b) => b !== wispr);
  tampered.brands.unverified.push({ ...wispr, signals: ['affiliate'] });
}
let caughtBrand = false;
let brandMsg = '';
try {
  assertCanonicalConsistency(tampered);
} catch (e) {
  caughtBrand = true;
  brandMsg = (e.failures || []).join(' | ');
}
check('§2↔§3 disagreement is caught', caughtBrand, brandMsg);
console.log(`        → ${brandMsg.slice(0, 160)}`);

console.log('\n=== 5. Assertion CATCHES a pin violation ===');
const pinTampered = JSON.parse(JSON.stringify(report));
pinTampered.pinnedVideoIds = [...pinTampered.pinnedVideoIds, 'vid999-not-in-appendix'];
let caughtPin = false;
let pinMsg = '';
try {
  assertCanonicalConsistency(pinTampered);
} catch (e) {
  caughtPin = true;
  pinMsg = (e.failures || []).join(' | ');
}
check('Pin violation is caught', caughtPin, pinMsg);
console.log(`        → ${pinMsg.slice(0, 160)}`);

console.log('\n=== 6. Assertion CATCHES a silent pin change ===');
const silentPin = JSON.parse(JSON.stringify(report));
silentPin.pinAudit.changed = true;
silentPin.pinAudit.recaptured = false;
silentPin.pinAudit.dropped = ['vid001'];
let caughtSilent = false;
let silentMsg = '';
try {
  assertCanonicalConsistency(silentPin);
} catch (e) {
  caughtSilent = true;
  silentMsg = (e.failures || []).join(' | ');
}
check('Silent pin change is caught', caughtSilent, silentMsg);
console.log(`        → ${silentMsg.slice(0, 160)}`);

console.log('\n=== 7. Assertion CATCHES a sponsored row in the affiliate gate ===');
const gateTampered = JSON.parse(JSON.stringify(report));
gateTampered.brands.verified.push({
  brand: 'Ishan Sharma',
  count: 1,
  views: 112776,
  signals: ['sponsored_video', 'affiliate'],
  verification: 'verified',
  evidence: 'fake',
});
let caughtGate = false;
let gateMsg = '';
try {
  assertCanonicalConsistency(gateTampered);
} catch (e) {
  caughtGate = true;
  gateMsg = (e.failures || []).join(' | ');
}
check('Sponsored row in affiliate gate is caught', caughtGate, gateMsg);
console.log(`        → ${gateMsg.slice(0, 160)}`);

console.log('\n=== 8. Outreach uses the same registry ===');
check(
  'Sheet row "affiliate" + Runwayml resolves to clean',
  resolveStoredSignal('affiliate', 'Runwayml') === 'unsponsored'
);
check(
  'Sheet row "affiliate" + Wisprflow stays affiliate',
  resolveStoredSignal('affiliate', 'Wisprflow') === 'affiliate'
);
check(
  'A Runwayml-only creator is clean in the outreach queue',
  classifyLead({ channelName: 'Dan Martell', signal: resolveStoredSignal('affiliate', 'Runwayml') }) ===
    'clean_non_institutional'
);
check(
  'A Wisprflow creator is monetized in the outreach queue',
  classifyLead({ channelName: 'Dan Martell', signal: resolveStoredSignal('affiliate', 'Wisprflow') }) ===
    'monetized'
);

console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
console.log(`Headline: ${report.card.headline}`);
console.log(`Subhead:  ${report.card.subhead}`);
process.exit(fail === 0 ? 0 : 1);
