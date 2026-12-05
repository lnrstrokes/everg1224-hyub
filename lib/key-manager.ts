/**
 * KeyManager — rotates through a list of API keys when a provider rate-limits
 * or fails.
 *
 * The rule is deliberately narrow: only 429 (quota) and 5xx (provider fault)
 * advance to the next key. A 400 is OUR bug (bad payload, bad model name) and
 * retrying it with another key would just burn quota and hide the error.
 */

export type ProviderName = 'gemini' | 'groq';

export interface KeyAttemptResult<T> {
  ok: boolean;
  value?: T;
  /** Which key index produced the value, for diagnostics. */
  keyIndex?: number;
  error?: string;
  status?: number;
  /** How many keys we tried before giving up. */
  attempts: number;
}

/** True for errors where the correct response is "try a different key". */
export function isRotatableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export class KeyManager {
  private readonly keys: string[];
  private readonly label: string;

  constructor(keys: string[] | undefined, label: string) {
    // De-duplicate while preserving order; empty entries removed.
    this.keys = Array.from(new Set((keys || []).map((k) => (k || '').trim()).filter(Boolean)));
    this.label = label;
  }

  get size(): number {
    return this.keys.length;
  }

  get hasKeys(): boolean {
    return this.keys.length > 0;
  }

  /**
   * Marks a key index as temporarily exhausted for this process. Kept in module
   * scope so a burst of calls in one serverless invocation does not re-hit a
   * key that just returned 429.
   */
  private static exhausted = new Map<string, number>();

  private static EXHAUSTION_MS = 60_000;

  private isExhausted(key: string): boolean {
    const until = KeyManager.exhausted.get(key);
    if (!until) return false;
    if (Date.now() > until) {
      KeyManager.exhausted.delete(key);
      return false;
    }
    return true;
  }

  private markExhausted(key: string): void {
    KeyManager.exhausted.set(key, Date.now() + KeyManager.EXHAUSTION_MS);
  }

  /**
   * Runs `fn` against each key in turn until one succeeds or the list runs out.
   * `fn` must throw an object shaped `{ status, message }` on failure so we can
   * decide whether rotating is sensible.
   */
  async run<T>(fn: (key: string, index: number) => Promise<T>): Promise<KeyAttemptResult<T>> {
    if (!this.keys.length) {
      return {
        ok: false,
        attempts: 0,
        error: `No ${this.label} API key configured. Add one in Settings → AI Provider Keys.`,
      };
    }

    // Prefer keys not currently marked exhausted; fall back to the full list so
    // a transient 429 can never hard-lock the feature.
    const fresh = this.keys.map((k, i) => ({ k, i })).filter(({ k }) => !this.isExhausted(k));
    const candidates = fresh.length ? fresh : this.keys.map((k, i) => ({ k, i }));

    let attempts = 0;
    let lastError = '';
    let lastStatus = 0;

    for (const { k, i } of candidates) {
      attempts += 1;
      try {
        const value = await fn(k, i);
        return { ok: true, value, keyIndex: i, attempts };
      } catch (err: any) {
        const status = Number(err?.status || 0);
        lastError = String(err?.message || err || 'unknown error');
        lastStatus = status;

        if (!isRotatableStatus(status)) {
          // Non-rotatable (400/401/403/404) — surface immediately.
          return { ok: false, error: lastError, status, attempts };
        }
        this.markExhausted(k);
      }
    }

    return {
      ok: false,
      error: `All ${this.keys.length} ${this.label} key(s) failed. Last: ${lastError}`,
      status: lastStatus,
      attempts,
    };
  }
}

/** Normalises a fetch-shaped failure into the `{ status, message }` contract. */
export function httpError(status: number, message: string): Error & { status: number } {
  const e = new Error(message) as Error & { status: number };
  e.status = status;
  return e;
}
