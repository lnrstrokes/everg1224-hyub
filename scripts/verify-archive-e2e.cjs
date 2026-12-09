/**
 * End-to-end archive -> list -> recall against the real API routes, with the
 * Google Drive endpoints pointed at the local mock (drive-mock.cjs).
 *
 * Proves the three routes work together and that a failure is reported as an
 * explicit state rather than silent data loss. No real Google credentials.
 */
const crypto = require('crypto');
const http = require('http');

const API = process.env.API_BASE || 'http://127.0.0.1:4173';
const PASSWORD = process.env.ADMIN_PASSWORD || 'testpass123';

let failures = 0;
const check = (name, cond, detail = '') => {
  if (cond) console.log(`PASS  ${name}`);
  else { console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); failures++; }
};

const req = (method, path, body, token) =>
  new Promise((resolve, reject) => {
    const u = new URL(API + path);
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method,
        headers: { 'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}) } },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(out); } catch { /* non-json */ }
          resolve({ status: res.statusCode, json, text: out });
        });
      }
    );
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });

(async () => {
  // 1. Log in.
  const login = await req('POST', '/api/auth/unlock', { password: PASSWORD });
  check('admin login succeeds', login.status === 200 && !!login.json?.token, `HTTP ${login.status}`);
  const token = login.json?.token;
  if (!token) { console.log('\nCannot continue without a token.'); process.exit(1); }

  // 2. Archive a report.
  const report = {
    id: 'rep_e2e_1', title: 'E2E Archive Test', category: 'claude ai review',
    createdAt: '2026-12-08 10:00:00', channelsCount: 1, videosCount: 1, totalViews: 1000,
    leads: [{ channelName: 'No Code MBA' }], mentions: [{ channelName: 'No Code MBA' }],
    markdown: '# E2E',
  };
  const arch = await req('POST', '/api/reports/archive-drive', { reportId: report.id, report }, token);
  check('archive returns success', arch.status === 200 && arch.json?.success === true,
    `HTTP ${arch.status} ${arch.text.slice(0, 160)}`);
  const fileId = arch.json?.fileId;
  check('archive returns a file id', typeof fileId === 'string' && fileId.length > 0, String(fileId));
  check('archive states where the file lives', typeof arch.json?.storageNote === 'string');

  // 3. List the archive.
  const list = await req('GET', '/api/reports/drive-archive', null, token);
  check('list returns success', list.status === 200 && list.json?.success === true, `HTTP ${list.status}`);
  const files = list.json?.files || [];
  check('archived file appears in the list', files.some((f) => f.fileId === fileId),
    `files: ${files.map((f) => f.fileId).join(',')}`);
  check('listed file carries the app-side report id',
    files.some((f) => f.reportId === report.id), `reportIds: ${files.map((f) => f.reportId).join(',')}`);

  // 4. Recall it.
  const recall = await req('GET', `/api/reports/drive-archive/${encodeURIComponent(fileId)}`, null, token);
  check('recall returns success', recall.status === 200 && recall.json?.success === true,
    `HTTP ${recall.status} ${recall.text.slice(0, 160)}`);
  check('recalled report has the right id', recall.json?.report?.id === report.id,
    String(recall.json?.report?.id));
  check('recalled report keeps its title', recall.json?.report?.title === report.title);

  // 5. Failure path: unknown file id must be an explicit not_found, not a crash.
  const missing = await req('GET', '/api/reports/drive-archive/does_not_exist_xyz', null, token);
  check('unknown file id is an explicit error', missing.status >= 400 && missing.json?.success === false,
    `HTTP ${missing.status}`);
  check('unknown file id carries a code', typeof missing.json?.code === 'string', String(missing.json?.code));

  // 6. Unauthenticated access is refused.
  const noAuth = await req('GET', '/api/reports/drive-archive', null, null);
  check('unauthenticated list is refused', noAuth.status === 401 || noAuth.status === 403,
    `HTTP ${noAuth.status}`);

  console.log('');
  console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
})();
