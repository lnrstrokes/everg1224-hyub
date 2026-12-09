/**
 * GOOGLE OAUTH 2.0 — authorization-code flow with PKCE.
 *
 * Why this file exists: the app previously reached Google only through a
 * service-account JSON. That works for a Sheet the owner shares with the robot,
 * but it CANNOT send mail as a human, and it cannot act on a user's own Gmail.
 * The requirement is "send outreach from the user's own Gmail account", which is
 * only possible with a user-consented OAuth grant.
 *
 * Design decisions, and why:
 *
 *  - Authorization Code + PKCE (S256). The app is a public client (a browser
 *    talking to a serverless function), so a client secret alone is not a
 *    sufficient proof of possession. PKCE binds the code to this exact request.
 *
 *  - The `state` parameter is a signed, single-use, expiring nonce. Without it
 *    an attacker can hand the callback a code minted for THEIR account and the
 *    app would happily store it — account-linking CSRF.
 *
 *  - Refresh tokens are stored ENCRYPTED, server-side only, and are never
 *    returned to the browser. There is deliberately no route that echoes a
 *    token back.
 *
 *  - Scopes are requested incrementally and minimally. Gmail send is
 *    `gmail.send` (send only — NOT `gmail.readonly`, NOT full mailbox). Sheets
 *    is `spreadsheets` (needed to create/append to a sheet the user picks).
 *
 *  - No credential is ever hardcoded. Client id/secret come from env or the
 *    encrypted settings store, exactly like every other secret in this app.
 */

import crypto from 'crypto';

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

/**
 * Minimal scopes, grouped by the capability they unlock.
 *
 * `gmail.send` is deliberately chosen over `gmail.compose` or the full
 * `https://mail.google.com/`: the app needs to SEND outreach, and nothing else.
 * A narrower grant is both easier to justify to a security reviewer and less
 * damaging if a refresh token ever leaks.
 */
export const GOOGLE_SCOPES = {
  gmailSend: 'https://www.googleapis.com/auth/gmail.send',
  sheets: 'https://www.googleapis.com/auth/spreadsheets',
  userinfoEmail: 'https://www.googleapis.com/auth/userinfo.email',
  openid: 'openid',
} as const;

export type GoogleCapability = 'gmail' | 'sheets';

export function scopesFor(capabilities: GoogleCapability[]): string[] {
  const out = new Set<string>([GOOGLE_SCOPES.openid, GOOGLE_SCOPES.userinfoEmail]);
  for (const cap of capabilities) {
    if (cap === 'gmail') out.add(GOOGLE_SCOPES.gmailSend);
    if (cap === 'sheets') out.add(GOOGLE_SCOPES.sheets);
  }
  return Array.from(out);
}

/* -------------------------------------------------------------------------- */
/* PKCE + state                                                                */
/* -------------------------------------------------------------------------- */

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/**
 * A signed, expiring, single-use state token.
 *
 * Format: base64url(payload).base64url(hmac) where payload is
 * { n: nonce, t: issuedAtMs, c: capabilities, r: returnTo }.
 *
 * The HMAC key is the deployment-stable admin session secret, so every lambda
 * instance can verify a state minted by any other — a per-instance random key
 * would make the callback fail whenever it landed on a different instance.
 */
export interface OAuthState {
  nonce: string;
  issuedAt: number;
  capabilities: GoogleCapability[];
  returnTo: string;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function signState(state: OAuthState, secret: string): string {
  const payload = base64url(Buffer.from(JSON.stringify(state), 'utf8'));
  const sig = base64url(crypto.createHmac('sha256', secret).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyState(
  token: string,
  secret: string
): { ok: true; state: OAuthState } | { ok: false; error: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { ok: false, error: 'Malformed state token.' };
  const [payload, sig] = parts;

  const expected = base64url(crypto.createHmac('sha256', secret).update(payload).digest());
  // Constant-time compare: a length-varying compare leaks the signature.
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: 'State signature does not verify — possible CSRF.' };
  }

  let state: OAuthState;
  try {
    state = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
  } catch {
    return { ok: false, error: 'State payload is not valid JSON.' };
  }

  if (!state?.nonce || typeof state.issuedAt !== 'number') {
    return { ok: false, error: 'State payload is missing required fields.' };
  }
  if (Date.now() - state.issuedAt > STATE_TTL_MS) {
    return { ok: false, error: 'State token expired — restart the connection.' };
  }
  return { ok: true, state };
}

/* -------------------------------------------------------------------------- */
/* URL building + code exchange                                                */
/* -------------------------------------------------------------------------- */

export function buildAuthUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  capabilities: GoogleCapability[];
  loginHint?: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: scopesFor(opts.capabilities).join(' '),
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: 'S256',
    // offline + consent: without both, Google returns no refresh token on a
    // repeat authorization, and the connection silently dies an hour later.
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });
  if (opts.loginHint) params.set('login_hint', opts.loginHint);
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  token_type: string;
  id_token?: string;
}

export async function exchangeCodeForTokens(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{ ok: true; tokens: GoogleTokenResponse } | { ok: false; error: string }> {
  const body = new URLSearchParams({
    code: opts.code,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    redirect_uri: opts.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: opts.codeVerifier,
  });

  try {
    const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error_description || json?.error || `Token exchange failed (${res.status}).`,
      };
    }
    if (!json?.access_token) return { ok: false, error: 'Token response contained no access_token.' };
    return { ok: true, tokens: json as GoogleTokenResponse };
  } catch (err: any) {
    return { ok: false, error: `Token exchange request failed: ${err?.message || err}` };
  }
}

export async function refreshAccessToken(opts: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ ok: true; accessToken: string; expiresIn: number } | { ok: false; error: string }> {
  const body = new URLSearchParams({
    refresh_token: opts.refreshToken,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    grant_type: 'refresh_token',
  });

  try {
    const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: json?.error_description || json?.error || `Refresh failed (${res.status}).`,
      };
    }
    if (!json?.access_token) return { ok: false, error: 'Refresh response contained no access_token.' };
    return { ok: true, accessToken: json.access_token, expiresIn: Number(json.expires_in) || 3600 };
  } catch (err: any) {
    return { ok: false, error: `Refresh request failed: ${err?.message || err}` };
  }
}

export async function fetchUserEmail(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    return typeof json?.email === 'string' ? json.email : null;
  } catch {
    return null;
  }
}

export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await fetch(`${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Which capabilities a granted scope string actually covers. Used to show the
 * user precisely what was granted rather than assuming the request succeeded.
 */
export function grantedCapabilities(scope: string): GoogleCapability[] {
  const s = String(scope || '');
  const out: GoogleCapability[] = [];
  if (s.includes(GOOGLE_SCOPES.gmailSend)) out.push('gmail');
  if (s.includes(GOOGLE_SCOPES.sheets)) out.push('sheets');
  return out;
}
