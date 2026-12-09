# Findings — deployment, PWA installability, and report integrity

Audit of `lnrstrokes/evergreen-engine-hub` at `main` (`626a01b`), plus the fixes
applied on `fix/deploy-pwa-integrations`.

Every finding below states **what is wrong**, **where**, **the root cause**, and
**severity**. Severity is about user impact, not effort.

---

## 1. Live deployment: the reported URL is a protected preview

| | |
|---|---|
| **What** | `https://evergreen-engine-hub-er5t-1to3a93pp-lnr1.vercel.app/` redirects to a Vercel login page instead of serving the app. |
| **Where** | Vercel project settings — Deployment Protection. Not in the repo. |
| **Root cause** | **Platform-side.** The URL is a *preview* deployment (note the `-1to3a93pp-` hash). Vercel protects preview deployments by default with Vercel Authentication. Every path on that host — including `/sw.js` and `/manifest.webmanifest` — returns `302 → vercel.com/sso-api`. |
| **Evidence** | `curl -I` on `/`, `/manifest.webmanifest`, `/sw.js`, `/icons/icon-192.png` all return `302` to `vercel.com/sso-api`. The production domain `evergreen-engine-hub.vercel.app` returns `200` and serves the app. |
| **Severity** | **High** for anyone given a preview link; **none** for the production domain. |
| **Fix** | **A dashboard action, not a code change.** Either share the production domain, or in Vercel → Project → Settings → Deployment Protection, disable Vercel Authentication for Preview (or use "Standard Protection" with a shareable link). No repo change can bypass it. |

> The screenshot supplied shows the app's **own admin gate** ("Admin Access Gate
> · Protected Workspace"), not a Vercel page. That is expected behaviour, not a
> fault.

---

## 2. PWA installability

| | |
|---|---|
| **What** | Chrome reported "This app cannot be installed" on the preview URL. |
| **Where** | Consequence of finding 1, not a manifest or service-worker defect. |
| **Root cause** | The service worker script `/sw.js` was behind a cross-origin SSO redirect, so registration failed and Chrome's installability criteria were not met. On a host that serves the files, the app is installable. |
| **Evidence** | `Page.getInstallabilityErrors` (the same CDP call DevTools uses) returns **no errors** on the production domain and on a local production build. `scripts/audit-pwa.mjs` passes **34/34** on both. |
| **Severity** | **High** on the preview host; **none** on production. |
| **Fix** | Resolve finding 1. The manifest, icons, service worker, scope and offline shell are all correct and were left unchanged. |

**Verified PWA state** (production build, real Chromium):

- Manifest parses: `scope: /`, `start_url: /?source=pwa`, `display: standalone`.
- Icons decode at their declared sizes: 192, 512, maskable 192/512, apple-touch 180.
- Service worker registers, activates, claims scope `/`, precaches the shell.
- **With the network cut, a reload still renders the app.**
- `/api/*` is never cached (authenticated data must not be served stale).

**Install paths**

- **Chrome / Edge (desktop):** open the site → install icon in the address bar
  (or ⋮ → "Install Evergreen Intel Engine").
- **Android Chrome:** ⋮ → "Add to Home screen" / "Install app".
- **iOS Safari:** Share → "Add to Home Screen". Safari has no
  `beforeinstallprompt`; the app detects iOS and shows these exact steps.

---

## 3. Report integrity — silent zeros and missing sections

These were real defects in the generated report, found by running
`scripts/test-report.ts` (13 failing assertions) and reading the output.

| # | What was wrong | Where | Root cause | Severity |
|---|---|---|---|---|
| 3.1 | Clean-video concentration printed `0 ÷ 0 = 0%` | `canonical.ts` `concentration.cleanFormula` | `topCleanChannelPct` defaulted to `0` when there were no measurable clean views. A 0% share is a claim; the truth was "no data". | **High** — a brand reads 0% as "no concentration". |
| 3.2 | Hidden subscriber counts printed as `0` | `canonical.ts` channel ledger | `Number(m.subscribers \|\| 0)` coerced a hidden count to 0. | **High** — "0 subscribers" is a false claim. |
| 3.3 | No "Data Gaps & Missing Values" section | `renderReportMarkdown` | Section was never emitted; missing values were only implied. | **High** — no disclosure of what is absent. |
| 3.4 | No per-figure source/timestamp tags | `renderReportMarkdown` | Figures were printed bare. | **High** — not traceable. |
| 3.5 | Methodology omitted the last-three rule, the mean-vs-median rationale, the 70% guard, the ±6 bound, limitations and the sample-size caveat | `renderReportMarkdown` §8 | Section was a stub. | **High** — indefensible under scrutiny. |
| 3.6 | Appendix numbered §9 while the test/spec expects §10 | `renderReportMarkdown` | Section renumbering drift after §7 was inserted. | Low |

**Fixes applied**

- `topCleanChannelPct` is now `number | null`; with no measurable clean views it
  renders `n/a` **with the reason stated**, never `0%`.
- Subscriber counts are only recorded when positive; otherwise `null` → `n/a`.
- New **§7 Data Gaps & Missing Values**: lists every video whose view count is
  `null` by name, plus gap notes for hidden subscribers and insufficient
  last-three data.
- Every headline figure carries `[source: YouTube Data API v3 · videos.list @ <capture time>]`.
- **§8 Methodology** now states the data source, the pinned dataset, the sample
  size and its caveat, the full last-three rule (mean threshold, 70% guard,
  ±6 bound, advisory-not-filter), metric definitions, known limitations, and the
  explicit "no financial figures are estimated" line.
- Appendix renumbered to **§10**.

**Result:** `test-report.ts` 26/26, `test-canonical.ts` 24/24,
`test-last-three.ts` 8/8.

---

## 4. Serverless bundling (deployment risk)

| | |
|---|---|
| **What** | Vercel's file tracer followed only `api/index.ts` — zero files from `lib/` or `src/`. |
| **Where** | `vercel.json` |
| **Root cause** | `api/index.ts` imports `../lib/*.js`, which resolve to `.ts` sources the tracer does not follow. The deployed function would fail to resolve them at load. |
| **Severity** | **High** — the API would 500 on every route. |
| **Fix** | `functions["api/index.ts"].includeFiles = "{lib,src}/**"`, plus `memory: 1024`. `.nvmrc` (20) and `engines.node` pin the runtime. |

---

## 5. Integrations added

All routes are behind `requireAdminAuth` except the OAuth callback, which is
authenticated by a signed, expiring state nonce instead (Google redirects the
browser there without our bearer token).

| Route | Purpose |
|---|---|
| `GET /api/integrations/google/start` | Begins consent: PKCE (S256) + signed state. |
| `GET /api/integrations/google/callback` | Exchanges the code, stores the refresh token encrypted. |
| `POST /api/integrations/google/disconnect` | Revokes the grant at Google, clears it locally. |
| `POST /api/integrations/sheets/log` | Appends scan rows; creates the sheet on first use. |
| `POST /api/integrations/gmail/send` | Sends one outreach email as the user. |
| `POST /api/integrations/slack/notify` | Posts via webhook or bot token. |

**Security properties**

- Scopes are minimal: `gmail.send` (not full mailbox) + `spreadsheets`.
- The refresh token is encrypted at rest, never returned to the browser, and
  **never read from the environment** — it can only come from a user's consent.
- The PKCE verifier is stored encrypted and cleared when consumed.
- Gmail headers are stripped of CR/LF (header-injection guard).
- Slack's `{ok:false}`-on-HTTP-200 trap is handled.
- Missing values are written to Sheets as **empty cells, never 0**.

**Setup:** create an OAuth 2.0 Web client in Google Cloud Console, add
`<domain>/api/integrations/google/callback` as a redirect URI, then paste the
client ID/secret in Settings → Integrations (or set the env vars). Slack needs
either an incoming webhook URL or a bot token + channel.

---

## Verification summary

| Check | Result |
|---|---|
| `npx tsc --noEmit` | pass |
| `npm run build` | pass |
| `scripts/test-report.ts` | 26/26 |
| `scripts/test-canonical.ts` | 24/24 |
| `scripts/test-last-three.ts` | 8/8 |
| `scripts/test-integrations.ts` | 14/14 |
| `scripts/audit-pwa.mjs` | 34/34 |
| `Page.getInstallabilityErrors` | no errors |

**Not verified:** no live Google or Slack credentials were available, so the
OAuth round-trip and a real Gmail send / Sheets append / Slack post were
exercised only for their auth gating and their unconfigured-error paths. The
first live connection is the real test. iOS install was implemented per Apple's
documented meta tags and Share-sheet flow but not tested on a physical device.
