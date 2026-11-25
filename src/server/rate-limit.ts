/**
 * Fixed-window in-memory rate limiter. Demo-grade only: state is per server instance and resets on
 * deploy/cold start, so it is NOT production abuse protection (AGENTS.md §14).
 */
import "server-only";

export type RateLimiter = { check(key: string, nowMs: number): { ok: true } | { ok: false; retryAfterS: number } };

export function createRateLimiter(limit: number, windowMs: number, maxKeys = 10_000): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    check(key, nowMs) {
      const current = windows.get(key);
      if (!current || nowMs - current.start >= windowMs) {
        if (windows.size >= maxKeys) windows.clear();
        windows.set(key, { start: nowMs, count: 1 });
        return { ok: true };
      }
      if (current.count >= limit) {
        return { ok: false, retryAfterS: Math.ceil((current.start + windowMs - nowMs) / 1000) };
      }
      current.count += 1;
      return { ok: true };
    },
  };
}
