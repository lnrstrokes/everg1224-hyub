/**
 * Full feature walkthrough — clicks every tab, runs keyword searches, and
 * captures screenshots + the rendered text of each view.
 *
 * Run: node scripts/e2e-walkthrough.mjs [baseUrl]
 */
import puppeteer from 'puppeteer';
import fs from 'fs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = '/tmp/e2e';
fs.mkdirSync(OUT, { recursive: true });

const TABS = [
  'Dashboard',
  'Leads',
  'Brand Mentions',
  'Market Intel',
  'API Queue',
  'Strategy Packs',
  'AI Command',
  'Reports',
  'Settings',
];

const KEYWORDS = [
  'real estate CRM software',
  'investing apps review',
  'how to use Notion',
  'Figma workflow tutorial',
  'best AI tools 2026',
  'portfolio tracker tutorial',
];

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
});

const findings = { tabs: {}, searches: [], errors: [], apiCalls: [] };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.on('pageerror', (e) => findings.errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') findings.errors.push(m.text());
  });
  page.on('response', async (res) => {
    const url = res.url();
    if (url.includes('/api/')) {
      findings.apiCalls.push({ url: url.replace(BASE, ''), status: res.status() });
    }
  });

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 2000));

  // --- Walk every tab ------------------------------------------------------
  for (const tab of TABS) {
    const clicked = await page.evaluate((label) => {
      const els = Array.from(document.querySelectorAll('button, a, [role="tab"]'));
      const el = els.find((e) => (e.innerText || '').trim() === label);
      if (el) {
        el.click();
        return true;
      }
      return false;
    }, tab);

    if (!clicked) {
      findings.tabs[tab] = { clicked: false };
      console.log(`  SKIP  ${tab} (not found)`);
      continue;
    }

    await new Promise((r) => setTimeout(r, 1800));
    const text = await page.evaluate(() => document.body.innerText);
    const safe = tab.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await page.screenshot({ path: `${OUT}/tab-${safe}.png`, fullPage: false });

    findings.tabs[tab] = {
      clicked: true,
      chars: text.length,
      excerpt: text.slice(0, 500),
      hasNaN: /\bNaN\b/.test(text),
      hasUndefined: /\bundefined\b/.test(text),
      hasNull: /\bnull\b/.test(text),
      hasInfinity: /\bInfinity\b/.test(text),
    };
    console.log(
      `  OK    ${tab} — ${text.length} chars` +
        (findings.tabs[tab].hasNaN ? ' [NaN!]' : '') +
        (findings.tabs[tab].hasUndefined ? ' [undefined!]' : '') +
        (findings.tabs[tab].hasNull ? ' [null!]' : '')
    );
  }

  // --- Run keyword searches ------------------------------------------------
  console.log('\n--- keyword searches ---');
  for (const kw of KEYWORDS) {
    const result = await page.evaluate(async (q) => {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, maxResults: 25, order: 'relevance' }),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* non-JSON */
      }
      return { status: res.status, body: json, raw: text.slice(0, 300) };
    }, kw);

    findings.searches.push({ keyword: kw, ...result });
    const n = result.body?.mentions?.length ?? result.body?.videos?.length ?? 'n/a';
    console.log(`  ${result.status}  "${kw}" → ${n} results  ${result.body?.error || ''}`);
  }

  fs.writeFileSync(`${OUT}/findings.json`, JSON.stringify(findings, null, 2));
  console.log(`\nWrote ${OUT}/findings.json`);
  console.log(`API calls: ${findings.apiCalls.length}`);
  const bad = findings.apiCalls.filter((c) => c.status >= 400);
  console.log(`API errors: ${bad.length}`);
  for (const b of bad.slice(0, 10)) console.log(`  ${b.status} ${b.url}`);
} finally {
  await browser.close();
}
