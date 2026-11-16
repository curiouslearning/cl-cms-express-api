import type { Request, RequestHandler, Response } from 'express';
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

export interface RefusalLimiter {
  /** Throws 429 (with `Retry-After` and the `RateLimit-*` headers) when this client has used up its refusals. */
  check: (req: Request, res: Response) => void;
  /** Counts one refused request of this client. */
  record: (req: Request) => void;
}

/**
 * A fixed-window count of refused requests only (spec 025): when a guard refuses a request it calls `check` (429 once
 * the client's refusals are used up) and then `record`. Accepted requests are never counted or refused.
 */
export function createRefusalLimiter({
  max,
  windowMs,
  now = () => Date.now(),
  key = (req) => req.ip ?? 'unknown',
}: RateLimiterOptions): RefusalLimiter {
  const windows = new Map<string, Window>();
  const current = (id: string, at: number): Window | undefined => {
    const window = windows.get(id);
    if (window && window.resetAt > at) return window;
    windows.delete(id);
    return undefined;
  };
  return {
    check: (req, res) => {
      const at = now();
      const window = current(key(req), at);
      if (!window || window.count < max) return;
      const resetSeconds = String(Math.max(0, Math.ceil((window.resetAt - at) / 1000)));
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('RateLimit-Reset', resetSeconds);
      res.setHeader('Retry-After', resetSeconds);
      throw new TooManyRequestsError();
    },
    record: (req) => {
      const at = now();
      const id = key(req);
      const window = current(id, at);
      if (window) {
        window.count += 1;
        return;
      }
      // Lazily drop expired windows so the map cannot grow without bound.
      for (const [other, value] of windows) if (value.resetAt <= at) windows.delete(other);
      windows.set(id, { count: 1, resetAt: at + windowMs });
    },
  };
}
