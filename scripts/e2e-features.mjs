/**
 * End-to-end feature exercise — drives the real app in a real browser.
 *
 * Walks every tab, runs keyword searches, and captures what each view actually
 * renders. Screenshots are written to /tmp/e2e/ for visual inspection.
 *
 * Run: node scripts/e2e-features.mjs [baseUrl]
 */
import puppeteer from 'puppeteer';
import fs from 'fs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = '/tmp/e2e';
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
});

const report = { tabs: [], searches: [], errors: [] };

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  page.on('pageerror', (e) => report.errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text());
  });

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 1500));

  // The app is behind an admin lock screen on first launch.
  const bodyText = await page.evaluate(() => document.body.innerText);
  console.log('--- initial screen ---');
  console.log(bodyText.slice(0, 600));

  // Try to get past the lock screen if present.
  const lockVisible = /lock|password|admin/i.test(bodyText) && /unlock|sign in|enter/i.test(bodyText);
  if (lockVisible) {
    console.log('\n[lock screen detected — attempting first-launch claim]');
    const inputs = await page.$$('input');
    console.log(`found ${inputs.length} input(s)`);
    for (const inp of inputs) {
      const type = await inp.evaluate((el) => el.type);
      if (type === 'password' || type === 'text') {
        await inp.type('EvergreenAdmin2026!');
      }
    }
    const buttons = await page.$$('button');
    for (const b of buttons) {
      const t = await b.evaluate((el) => el.innerText);
      if (/unlock|claim|set|continue|enter|sign in/i.test(t)) {
        console.log(`clicking: ${t.trim()}`);
        await b.click();
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 3000));
  }

  const after = await page.evaluate(() => document.body.innerText);
  console.log('\n--- after lock attempt ---');
  console.log(after.slice(0, 800));
  await page.screenshot({ path: `${OUT}/00-after-lock.png`, fullPage: false });

  // Enumerate the navigation the app actually offers.
  const navItems = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll('button, a, [role="tab"]').forEach((el) => {
      const t = (el.innerText || '').trim();
      if (t && t.length < 40 && !/^\d+$/.test(t)) out.push(t);
    });
    return Array.from(new Set(out));
  });
  console.log('\n--- interactive labels found ---');
  console.log(navItems.slice(0, 60).join(' | '));

  report.tabs = navItems;
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
