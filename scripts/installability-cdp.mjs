/**
 * Asks CHROME ITSELF whether the page is installable.
 *
 * `Page.getInstallabilityErrors` is the same CDP method DevTools' Application
 * panel uses to render the "This app cannot be installed" message. Every other
 * check (manifest fields, icon sizes, SW scope) is our interpretation of the
 * spec; this is the browser's own verdict, so it is the one that decides.
 *
 * Also pulls `Page.getAppManifest` for the parsed manifest + parse errors.
 *
 * Run: node scripts/installability-cdp.mjs [baseUrl]
 */
import puppeteer from 'puppeteer';

const BASE = process.argv[2] || 'http://localhost:4173';

const browser = await puppeteer.launch({
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  const client = await page.createCDPSession();

  // Installability is only evaluated for a SECURE origin.
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });

  const origin = await page.evaluate(() => location.origin);
  const secure = await page.evaluate(() => window.isSecureContext);
  console.log(`\norigin      : ${origin}`);
  console.log(`secureContext: ${secure}`);

  // Let the SW register + activate before asking.
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready.catch(() => {});
    }
  });
  await new Promise((r) => setTimeout(r, 1500));

  const manifest = await client.send('Page.getAppManifest');
  console.log(`\n=== Page.getAppManifest ===`);
  console.log(`url     : ${manifest.url || '(none)'}`);
  console.log(`errors  : ${manifest.errors?.length ?? 0}`);
  for (const e of manifest.errors ?? []) {
    console.log(`  - ${e.message}${e.critical ? '  [CRITICAL]' : ''}`);
  }
  const parsed = manifest.parsed ?? manifest.data ? safeParse(manifest.data) : null;
  if (parsed) {
    console.log(`  name     : ${parsed.name}`);
    console.log(`  start_url: ${parsed.start_url}`);
    console.log(`  scope    : ${parsed.scope}`);
    console.log(`  display  : ${parsed.display}`);
    console.log(`  icons    : ${(parsed.icons ?? []).map((i) => `${i.sizes}:${i.purpose ?? 'any'}`).join(', ')}`);
  }

  console.log(`\n=== Page.getInstallabilityErrors (CHROME'S VERDICT) ===`);
  const inst = await client.send('Page.getInstallabilityErrors');
  const errors = inst.installabilityErrors ?? [];
  if (errors.length === 0) {
    console.log('  (none) — Chrome considers this page installable.');
  } else {
    for (const e of errors) {
      console.log(`  ERROR ${e.errorId}${e.errorArguments?.length ? ` ${JSON.stringify(e.errorArguments)}` : ''}`);
    }
  }

  // The SW's actual state, as the browser sees it.
  const sw = await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations();
    return regs.map((r) => ({
      scope: r.scope,
      active: Boolean(r.active),
      state: r.active?.state ?? null,
      scriptURL: r.active?.scriptURL ?? null,
    }));
  });
  console.log(`\n=== Service workers ===`);
  console.log(JSON.stringify(sw, null, 2));

  const controlled = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  console.log(`controller present: ${controlled}`);

  console.log(`\n====================================================`);
  console.log(errors.length === 0 ? 'INSTALLABLE: yes (Chrome reports no errors)' : `INSTALLABLE: NO (${errors.length} error(s))`);
  console.log(`====================================================`);
} finally {
  await browser.close();
}

function safeParse(data) {
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}
