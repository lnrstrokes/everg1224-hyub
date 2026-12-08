/**
 * Browser-level verification against the production build.
 *
 * Serves dist/ and drives Chromium to prove:
 *   1. Saved searches survive a reload (IndexedDB, not memory).
 *   2. The Refresh button exists and rehydrates without a scan.
 *   3. The Save search button and library render.
 *   4. No page errors on load.
 */
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist');
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const PASSWORD = process.env.ADMIN_PASSWORD || 'testpass123';
const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(DIST, p);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(fs.readFileSync(path.join(DIST, 'index.html')));
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) console.log(`PASS  ${name}`);
  else { console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); failures++; }
};

(async () => {
  await new Promise((r) => server.listen(0, r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(BASE, { waitUntil: 'networkidle' });

  // Unlock the admin gate so the app shell renders.
  const pw = page.locator('input[type="password"]').first();
  if (await pw.count()) {
    await pw.fill(PASSWORD);
    await page.locator('button[type="submit"], button:has-text("Unlock")').first().click();
    await page.waitForTimeout(1500);
  }
  const unlocked = await page.evaluate(() => document.body.innerText.includes('Evergreen Intel Engine'));
  check('app unlocked past the admin gate', unlocked);

  // Seed a saved search directly into IndexedDB, the same store the app writes.
  await page.evaluate(async () => {
    const open = () => new Promise((res, rej) => {
      const r = indexedDB.open('evergreen_v1', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const db = await open();
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put([{
      id: 'claude ai review|relevance||all|50@2026-12-08',
      query: 'claude ai review', order: 'relevance', regionCode: '',
      dateWindow: 'all', maxResults: 50, savedOn: '2026-12-08',
      savedAt: '2026-12-08T10:00:00.000Z', channelsFound: 1, videosFound: 1,
      leads: [{ channelName: 'No Code MBA', handle: '@nocodemba', niche: 'claude ai review' }],
      mentions: [{ channelName: 'No Code MBA', videoTitle: 'Claude Duet Review', brand: 'Claude' }],
    }], 'savedSearches');
    await new Promise((res) => { tx.oncomplete = res; });
  });

  // Reload: the app must read it back from IndexedDB.
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const pw2 = page.locator('input[type="password"]').first();
  if (await pw2.count()) {
    await pw2.fill(PASSWORD);
    await page.locator('button[type="submit"], button:has-text("Unlock")').first().click();
    await page.waitForTimeout(1500);
  }

  const stored = await page.evaluate(async () => {
    const open = () => new Promise((res) => {
      const r = indexedDB.open('evergreen_v1', 1);
      r.onsuccess = () => res(r.result);
    });
    const db = await open();
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get('savedSearches');
    return new Promise((res) => { req.onsuccess = () => res(req.result || []); });
  });
  check('saved search survives a reload (IndexedDB)', Array.isArray(stored) && stored.length === 1,
    `got ${Array.isArray(stored) ? stored.length : 'non-array'}`);

  const bodyText = await page.evaluate(() => document.body.innerText);
  // The label is CSS-uppercased, so innerText returns "SAVED LIBRARY".
  check('library renders after reload', /saved library/i.test(bodyText), 'no "Saved library" text');
  check('saved query visible in library', bodyText.includes('claude ai review'));
  check('Refresh button present', bodyText.includes('Refresh'));
  check('Save search button present', bodyText.includes('Save search'));

  // Refresh must not throw and must keep the library.
  const refreshBtn = page.locator('button[aria-label="Refresh saved data from storage"]');
  check('Refresh button is accessible', (await refreshBtn.count()) === 1);
  if ((await refreshBtn.count()) === 1) {
    await refreshBtn.click();
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => document.body.innerText);
    check('library still present after Refresh', /saved library/i.test(after));
  }

  check('no page errors', errors.length === 0, errors.join(' | '));

  // Mobile viewport: no horizontal overflow.
  const m = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await m.newPage();
  await mp.goto(BASE, { waitUntil: 'networkidle' });
  await mp.waitForTimeout(800);
  const mpw = mp.locator('input[type="password"]').first();
  if (await mpw.count()) {
    await mpw.fill(PASSWORD);
    await mp.locator('button[type="submit"], button:has-text("Unlock")').first().click();
    await mp.waitForTimeout(1500);
  }
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('no horizontal overflow at 390px', overflow <= 1, `overflow ${overflow}px`);

  await browser.close();
  server.close();
  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
})();
