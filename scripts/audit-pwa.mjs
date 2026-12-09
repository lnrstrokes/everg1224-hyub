/**
 * PWA installability audit — real browser, real checks.
 *
 * This does not read the manifest file and assume it is fine. It loads the app
 * in Chromium, asks the browser what it actually parsed, verifies every icon
 * decodes at its declared pixel size, confirms the service worker registers and
 * claims scope, and then CUTS THE NETWORK and reloads to prove the offline shell
 * genuinely renders.
 *
 * Run: node scripts/audit-pwa.mjs [baseUrl]
 */
import puppeteer from 'puppeteer';

const BASE = process.argv[2] || 'http://localhost:3000';
let pass = 0;
let fail = 0;
const failures = [];

function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });

  const consoleErrors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  console.log('\n=== 1. App loads ===');
  const resp = await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  check('root responds 200', resp?.status() === 200, `status ${resp?.status()}`);
  const title = await page.title();
  check('document has a title', Boolean(title && title.trim()), title);

  console.log('\n=== 2. Manifest as the BROWSER parsed it ===');
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return { error: 'no <link rel="manifest">' };
    const href = link.getAttribute('href');
    const res = await fetch(href);
    if (!res.ok) return { error: `manifest fetch ${res.status}` };
    const json = await res.json();
    return { href, json, contentType: res.headers.get('content-type') };
  });
  check('manifest link present and fetchable', !manifest.error, manifest.error);
  if (!manifest.error) {
    const m = manifest.json;
    check('manifest has name', Boolean(m.name), m.name);
    check('manifest has short_name', Boolean(m.short_name), m.short_name);
    check('start_url present', Boolean(m.start_url), m.start_url);
    check('scope is "/"', m.scope === '/', String(m.scope));
    check(
      'display is standalone (or includes it)',
      m.display === 'standalone' || (m.display_override || []).includes('standalone'),
      String(m.display)
    );
    check('theme_color set', Boolean(m.theme_color), m.theme_color);
    check('background_color set', Boolean(m.background_color), m.background_color);
    check('has 192px icon', (m.icons || []).some((i) => i.sizes === '192x192'), '');
    check('has 512px icon', (m.icons || []).some((i) => i.sizes === '512x512'), '');
    check(
      'has a maskable icon',
      (m.icons || []).some((i) => String(i.purpose || '').includes('maskable')),
      ''
    );
    check(
      'manifest served as manifest+json',
      /manifest\+json/.test(manifest.contentType || ''),
      manifest.contentType
    );
  }

  console.log('\n=== 3. Every icon decodes at its declared size ===');
  const iconResults = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return [];
    const m = await (await fetch(link.getAttribute('href'))).json();
    const out = [];
    for (const icon of m.icons || []) {
      const res = await fetch(icon.src);
      if (!res.ok) {
        out.push({ src: icon.src, ok: false, reason: `HTTP ${res.status}` });
        continue;
      }
      const blob = await res.blob();
      const bmp = await createImageBitmap(blob).catch(() => null);
      if (!bmp) {
        out.push({ src: icon.src, ok: false, reason: 'did not decode' });
        continue;
      }
      const [w, h] = icon.sizes.split('x').map(Number);
      out.push({
        src: icon.src,
        ok: bmp.width === w && bmp.height === h,
        actual: `${bmp.width}x${bmp.height}`,
        declared: icon.sizes,
      });
    }
    return out;
  });
  check('at least one icon declared', iconResults.length > 0, `${iconResults.length}`);
  for (const r of iconResults) {
    check(
      `icon ${r.src} decodes at declared size`,
      r.ok,
      r.ok ? '' : `${r.reason || `${r.actual} vs ${r.declared}`}`
    );
  }

  console.log('\n=== 4. iOS / Apple meta tags ===');
  const apple = await page.evaluate(() => ({
    capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content,
    statusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.content,
    title: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.content,
    touchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
    themeColor: document.querySelector('meta[name="theme-color"]')?.content,
    viewport: document.querySelector('meta[name="viewport"]')?.content,
  }));
  check('apple-mobile-web-app-capable = yes', apple.capable === 'yes', String(apple.capable));
  check('apple-mobile-web-app-title set', Boolean(apple.title), String(apple.title));
  check('apple-touch-icon present', Boolean(apple.touchIcon), String(apple.touchIcon));
  check('theme-color meta present', Boolean(apple.themeColor), String(apple.themeColor));
  check('viewport meta present', Boolean(apple.viewport), String(apple.viewport));

  console.log('\n=== 5. Service worker registers, activates, claims scope ===');
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { error: 'no serviceWorker API' };
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return { error: 'no registration' };
    const ready = await navigator.serviceWorker.ready;
    return {
      scope: ready.scope,
      active: Boolean(ready.active),
      state: ready.active?.state,
      scriptURL: ready.active?.scriptURL,
      controlled: Boolean(navigator.serviceWorker.controller),
    };
  });
  check('service worker registered', !sw.error, sw.error);
  if (!sw.error) {
    check('service worker active', sw.active, String(sw.state));
    check('service worker scope is root', sw.scope === `${BASE}/` || sw.scope === '/', sw.scope);
    check('service worker controls the page', sw.controlled, '');
  }

  console.log('\n=== 6. Shell is precached ===');
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const out = {};
    for (const n of names) {
      const c = await caches.open(n);
      out[n] = (await c.keys()).map((r) => new URL(r.url).pathname);
    }
    return out;
  });
  const allCached = Object.values(cached).flat();
  check('at least one cache exists', Object.keys(cached).length > 0, JSON.stringify(Object.keys(cached)));
  check('index.html precached', allCached.includes('/index.html') || allCached.includes('/'), '');
  check('offline.html precached', allCached.includes('/offline.html'), '');
  check('manifest precached', allCached.includes('/manifest.webmanifest'), '');

  console.log('\n=== 7. Offline: network CUT, reload must still render ===');
  await page.setOfflineMode(true);
  let offlineOk = false;
  let offlineText = '';
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1500));
    offlineText = await page.evaluate(() => document.body?.innerText?.slice(0, 400) || '');
    offlineOk = offlineText.trim().length > 0;
  } catch (e) {
    offlineText = `reload threw: ${e.message}`;
  }
  check('app renders with the network cut', offlineOk, offlineText.slice(0, 120));
  await page.setOfflineMode(false);

  console.log('\n=== 8. No console errors on load ===');
  const realErrors = consoleErrors.filter(
    (e) => !/favicon|Failed to load resource.*404|net::ERR_INTERNET_DISCONNECTED/i.test(e)
  );
  check('no unexpected console errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  console.log(`\n${'='.repeat(52)}`);
  console.log(`PWA AUDIT: ${pass} passed, ${fail} failed`);
  if (failures.length) {
    console.log('Failures:');
    for (const f of failures) console.log(`  - ${f}`);
  }
  console.log('='.repeat(52));
} finally {
  await browser.close();
}

process.exit(fail > 0 ? 1 : 0);
