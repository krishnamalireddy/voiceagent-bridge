import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Constant-time check of an Authorization header against allowed tokens. */
export function createTokenChecker(
  tokens: readonly string[],
): (header: string | undefined) => boolean {
  const allowed = tokens.map(digest);
  return (header) => {
    if (!header) return false;
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!match?.[1]) return false;
    const given = digest(match[1].trim());
    let ok = false;
    for (const token of allowed) ok = timingSafeEqual(given, token) || ok;
    return ok;
  };
}

/** Fixed-window, in-memory rate limiter keyed by client IP. */
export function createRateLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();
  return (key: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } => {
    if (now - lastSweep > windowMs) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      lastSweep = now;
    }
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    return {
      allowed: entry.count <= max,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  };
}
