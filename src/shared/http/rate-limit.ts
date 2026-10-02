import type { Request, RequestHandler } from 'express';
import { TooManyRequestsError } from './errors';

export interface RateLimiterOptions {
  /** Requests allowed per key per window. */
  max: number;
  windowMs: number;
  /** Clock in milliseconds (injected in tests). */
  now?: () => number;
  /** Who is counted: the client IP (honouring `trust proxy`) by default. */
  key?: (req: Request) => string;
}

interface Window {
  count: number;
  resetAt: number;
}

/**
 * Fixed-window limiter. Sets `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds) on every
 * response; over the limit it adds `Retry-After` and answers 429 in the error envelope. Counters live in this
 * closure: per process, reset on restart (a shared store comes with the real backends).
 */
export function createRateLimiter({
  max,
  windowMs,
  now = () => Date.now(),
  key = (req) => req.ip ?? 'unknown',
}: RateLimiterOptions): RequestHandler {
  const windows = new Map<string, Window>();

  return (req, res, next) => {
    const at = now();
    const id = key(req);
    let window = windows.get(id);
    if (!window || window.resetAt <= at) {
      // Lazily drop expired windows so the map cannot grow without bound.
      for (const [other, value] of windows) if (value.resetAt <= at) windows.delete(other);
      window = { count: 0, resetAt: at + windowMs };
      windows.set(id, window);
    }
    window.count += 1;
    const resetSeconds = Math.max(0, Math.ceil((window.resetAt - at) / 1000));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - window.count)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));
    if (window.count > max) {
      res.setHeader('Retry-After', String(resetSeconds));
      throw new TooManyRequestsError();
    }
    next();
  };
}
