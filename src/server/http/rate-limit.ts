// A simple fixed window per client address for login, registration and
// invitation checks.
export class RateLimiter {
  private readonly hits = new Map<string, { n: number; until: number }>();
  private readonly attempts: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly maxKeys: number;

  /** `maxKeys`: the addresses kept at most; the oldest go first (#619) [V]. */
  constructor(
    attempts: number,
    windowMs: number,
    now: () => number,
    maxKeys = 10_000,
  ) {
    this.attempts = attempts;
    this.windowMs = windowMs;
    this.now = now;
    this.maxKeys = maxKeys;
  }

  /** Counts one attempt; true when the address is over the limit. */
  limited(key: string): boolean {
    const t = this.now();
    let entry = this.hits.get(key);
    if (!entry || entry.until <= t) {
      entry = { n: 0, until: t + this.windowMs };
      // A new window is the newest entry; at the size cap the windows that
      // are over go first, then the oldest address (#619).
      this.hits.delete(key);
      if (this.hits.size >= this.maxKeys) this.sweep();
      if (this.hits.size >= this.maxKeys)
        this.hits.delete(this.hits.keys().next().value!);
      this.hits.set(key, entry);
    }
    entry.n++;
    return entry.n > this.attempts;
  }

  /** Forgets windows that are over (called now and then). */
  sweep(): void {
    const t = this.now();
    for (const [k, v] of this.hits) if (v.until <= t) this.hits.delete(k);
  }

  get size(): number {
    return this.hits.size;
  }
}
