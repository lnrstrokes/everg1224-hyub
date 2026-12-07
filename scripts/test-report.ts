// End-to-end check of /api/reports/generate: boots the Express app in-process,
// authenticates, posts a realistic payload, and asserts the report is
// deterministic, sourced, and honest about missing data.
import app from '../api/index.ts';

process.env.ADMIN_PASSWORD = 'test-password-123';

const server = app.listen(0);
const port = (server.address() as any).port;
const BASE = `http://127.0.0.1:${port}`;

let failures = 0;
const check = (name: string, pass: boolean, detail = '') => {
  if (!pass) failures++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const leads = [
  {
    id: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    channelName: 'Consistent Creator',
    handle: '@consistent',
    subscribers: 120000,
    dailyViews: 4000,
    country: 'US',
    regionTier: 1,
    hasAdsOrMonetization: true,
    verifiedMentions: 1,
    lastThree: {
      status: 'ok',
      reason: null,
      requested: 3,
      returned: 3,
      videos: [],
      totalViews: 300000,
      medianViews: 100000,
      meanViews: 100000,
      topVideoSharePct: 40,
      videosAboveThreshold: 3,
      thresholdViews: 25000,
      consistency: 'consistent',
      consistencyNote: 'All 3 recent uploads cleared 25,000 views.',
      scoreAdjustment: 6,
      fetchedAtUtc: '2026-12-05T00:00:00Z',
      source: 'YouTube Data API v3',
    },
  },
  {
    id: 'UCbbbbbbbbbbbbbbbbbbbbbb',
    channelName: 'One Hit Wonder',
    handle: '@onehit',
    subscribers: 0, // hidden -> must surface as a data gap, not a zero
    dailyViews: 900,
    country: 'GB',
    regionTier: 1,
    hasAdsOrMonetization: false,
    verifiedMentions: 0,
    lastThree: {
      status: 'ok',
      reason: null,
      requested: 3,
      returned: 3,
      videos: [],
      totalViews: 1001000,
      medianViews: 500,
      meanViews: 333667,
      topVideoSharePct: 99.9,
      videosAboveThreshold: 1,
      thresholdViews: 83417,
      consistency: 'single_video_dependent',
      consistencyNote: 'One video holds 99.9% of views.',
      scoreAdjustment: -6,
      fetchedAtUtc: '2026-12-05T00:00:00Z',
      source: 'YouTube Data API v3',
    },
  },
];

const mentions = [
  {
    id: 'yt_aaaaaaaaaaa',
    brand: 'NordVPN',
    channelName: 'Consistent Creator',
    channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    videoTitle: 'Best VPN setup 2026',
    videoId: 'aaaaaaaaaaa',
    videoUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
    type: 'sponsored_video',
    code: 'NORD20',
    snippet: 'Sponsored by NordVPN. Use code NORD20.',
    verifiedAt: '2026-11-20',
    viewCount: 250000,
    dailyViews: 5000,
    daysSincePublished: 50,
    hasAdsOrMonetization: true,
  },
  {
    id: 'yt_bbbbbbbbbbb',
    brand: 'None (Clean Video)',
    channelName: 'One Hit Wonder',
    channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb',
    videoTitle: 'My desk setup',
    videoId: 'bbbbbbbbbbb',
    videoUrl: 'https://www.youtube.com/watch?v=bbbbbbbbbbb',
    type: 'unsponsored',
    code: null,
    snippet: 'Clean video.',
    verifiedAt: '2026-11-25',
    viewCount: null, // missing -> must be excluded, not zeroed
    dailyViews: 0,
    daysSincePublished: 10,
    hasAdsOrMonetization: false,
  },
];

(async () => {
  // Authenticate
  const unlock = await fetch(`${BASE}/api/auth/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password-123' }),
  });
  const unlockData: any = await unlock.json();
  check('admin unlock', unlock.ok && Boolean(unlockData.token), `HTTP ${unlock.status}`);
  const token = unlockData.token;

  const post = async () => {
    const res = await fetch(`${BASE}/api/reports/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        query: 'vpn review',
        reportTitle: 'Test Audit',
        capturedAtUtc: '2026-12-05 20:00 UTC',
        leads,
        mentions,
      }),
    });
    return { status: res.status, data: (await res.json()) as any };
  };

  const a = await post();
  const b = await post();

  check('report endpoint 200', a.status === 200, `HTTP ${a.status}`);
  const md: string = a.data.reportMarkdown || '';
  check('report is non-empty', md.length > 1000, `${md.length} chars`);
  check('generatedBy is deterministic', a.data.generatedBy === 'deterministic', a.data.generatedBy);
  check('report is byte-identical across runs', md === b.data.reportMarkdown);

  // Required sections
  for (const section of [
    '## 1. Executive Summary',
    '## 2. Signal Breakdown',
    '## 5. Comment Signals (Inferred — Not Measured)',
    '## 7. Last-Three-Upload Consistency',
    '## 8. Data Gaps & Missing Values',
    '## 9. Methodology & Definitions',
    '## 10. Provenance Appendix',
  ]) {
    check(`section present: ${section}`, md.includes(section));
  }

  // Traceability
  check('figures carry a source tag', /\[source: [^\]]+ @ 2026-12-05 20:00 UTC\]/.test(md));
  check('provenance lists the video ID', md.includes('aaaaaaaaaaa'));
  check('provenance names the API endpoint', md.includes('videos.list'));

  // Missing data handling
  check('missing view count reported as a gap', /no view count returned by the API/.test(md));
  check('missing subscriber count reported as a gap', /no subscriber count/.test(md));
  check('missing value rendered as n/a, not 0', md.includes('| One Hit Wonder | bbbbbbbbbbb | n/a |'));

  // Last-three signal
  check('consistent channel listed', md.includes('Consistent Creator | consistent'));
  check('single-video channel listed', md.includes('One Hit Wonder | single_video_dependent'));
  check('signal declared advisory, not a filter', /never removes a channel from the results/.test(md));

  // Methodology
  check('methodology states the mean rule', /25% of the channel's \*\*mean\*\* views/.test(md));
  check('methodology states the 70% guard', /70% of the sampled views/.test(md));
  check('methodology states the ±6 bound', /bounded to ±6 points/.test(md));
  check('methodology lists limitations', /Known limitations/.test(md));

  // Sample caveat
  check('sample-size caveat present', /Sample size: 2 videos/.test(md));
  check('thin sample flagged', /small sample/.test(md));

  // No fabricated financials: the only permitted mentions are the explicit
  // "we do not estimate these" statements in the methodology.
  const financialHits = md
    .split('\n')
    .filter((line) => /\bCPM\b|\bspend\b|\bbudget\b/i.test(line))
    .filter((line) => !/No financial figures|Zero Financial Claims|spend"\/"budget"\/"CPM"/i.test(line));
  check('no fabricated CPM/spend claims', financialHits.length === 0, financialHits.slice(0, 2).join(' | '));

  server.close();
  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  server.close();
  process.exit(2);
});
