// Smoke test for the integration routes: they must be auth-gated, and must
// return a clear, actionable error (never a silent success) when unconfigured.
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

(async () => {
  // 1. Every integration route must reject an unauthenticated caller.
  for (const [method, path] of [
    ['GET', '/api/integrations/google/start'],
    ['POST', '/api/integrations/google/disconnect'],
    ['POST', '/api/integrations/sheets/log'],
    ['POST', '/api/integrations/gmail/send'],
    ['POST', '/api/integrations/slack/notify'],
  ] as const) {
    const res = await fetch(`${BASE}${path}`, { method });
    check(`${method} ${path} requires auth`, res.status === 401, `HTTP ${res.status}`);
  }

  // The callback is intentionally NOT auth-gated (Google redirects the browser
  // there), but it must still refuse a request with no valid state.
  const cb = await fetch(`${BASE}/api/integrations/google/callback?code=x&state=bogus`);
  check('callback rejects an unsigned state', cb.status === 400, `HTTP ${cb.status}`);

  // 2. Authenticate, then confirm each route fails LOUDLY when unconfigured.
  const unlock = await fetch(`${BASE}/api/auth/unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'test-password-123' }),
  });
  const { token } = (await unlock.json()) as any;
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const start = await fetch(`${BASE}/api/integrations/google/start`, { headers: auth });
  const startBody: any = await start.json();
  check(
    'google/start explains the missing client credentials',
    start.status === 400 && /client ID/i.test(startBody.error || ''),
    startBody.error
  );

  const gmail = await fetch(`${BASE}/api/integrations/gmail/send`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ to: 'a@b.com', subject: 'hi' }),
  });
  const gmailBody: any = await gmail.json();
  check(
    'gmail/send says Google is not connected',
    gmail.status === 400 && /not connected/i.test(gmailBody.error || ''),
    gmailBody.error
  );

  const sheets = await fetch(`${BASE}/api/integrations/sheets/log`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ rows: [{ loggedAtUtc: 'x', query: 'q', channelName: 'c', videoId: 'v', signal: 'unsponsored', views: null }] }),
  });
  const sheetsBody: any = await sheets.json();
  check(
    'sheets/log says Google is not connected',
    sheets.status === 400 && /not connected/i.test(sheetsBody.error || ''),
    sheetsBody.error
  );

  const slack = await fetch(`${BASE}/api/integrations/slack/notify`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ text: 'hello' }),
  });
  const slackBody: any = await slack.json();
  check(
    'slack/notify says Slack is not configured',
    slack.status === 400 && /not configured/i.test(slackBody.error || ''),
    slackBody.error
  );

  // 3. The masked settings projection must expose the new fields and must never
  //    leak a secret.
  const settings = await fetch(`${BASE}/api/settings`, { headers: auth });
  const sBody: any = await settings.json();
  const s = sBody.settings || {};
  check('settings exposes googleConnected', typeof s.googleConnected === 'boolean');
  check('settings exposes slackConnected', typeof s.slackConnected === 'boolean');
  check('settings exposes the new has-flags', 'googleOAuthRefreshToken' in (s.has || {}));
  const raw = JSON.stringify(sBody);
  check('settings never returns a raw refresh token', !/1\/\/[A-Za-z0-9_-]{20,}/.test(raw));

  server.close();
  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURES`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  server.close();
  process.exit(2);
});
