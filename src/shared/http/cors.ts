import type { RequestHandler } from 'express';

export interface CorsOptions {
  /** Exact origins (scheme://host[:port]) allowed to call the API with credentials. */
  allowedOrigins: readonly string[];
  /** Also allow any http(s)://localhost or 127.0.0.1 origin (development convenience). */
  allowLocalhost: boolean;
  /** Seconds a browser may cache a preflight result. */
  maxAgeSeconds?: number;
  /** Also allow the test-only `X-Mock-User` header (only when the test identity is enabled). */
  allowTestHeader?: boolean;
  /**
   * Path prefixes any origin may read without credentials (`Access-Control-Allow-Origin: *`, never
   * `…-Credentials`), on every response and preflight: documents fetched by apps on other origins (spec 010).
   */
  anyOriginPaths?: readonly string[];
}

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id'];
const TEST_HEADER = 'X-Mock-User';
/** Response headers the contract defines that browser code may read. */
const EXPOSED_HEADERS = [
  'Location',
  'Retry-After',
  'X-Request-Id',
  'RateLimit-Limit',
  'RateLimit-Remaining',
  'RateLimit-Reset',
].join(', ');

/**
 * Response headers any origin may read on the any-origin paths: the schema version of a public content document
 * (spec 017, contract §6.6), which the game reads from its own origin.
 */
const ANY_ORIGIN_EXPOSED_HEADERS = 'X-Content-Schema-Version';

const normalizeOrigin = (origin: string): string | undefined => {
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
};

export function isOriginAllowed(origin: string | undefined, options: CorsOptions): boolean {
  if (!origin) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (options.allowLocalhost) {
    const { hostname } = new URL(normalized);
    if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
  }
  return options.allowedOrigins.some((allowed) => normalizeOrigin(allowed) === normalized);
}

/**
 * Credentialed CORS with an explicit origin allowlist. Disallowed origins get no CORS headers,
 * so the browser blocks the response; preflights always end here with 204.
 */
export function createCors(options: CorsOptions): RequestHandler {
  const maxAge = String(options.maxAgeSeconds ?? 600);
  const allowedHeaders = [...ALLOWED_HEADERS, ...(options.allowTestHeader ? [TEST_HEADER] : [])].join(', ');
  const anyOriginPaths = (options.anyOriginPaths ?? []).map((path) => path.toLowerCase());
  const isAnyOrigin = (path: string): boolean => {
    const lower = path.toLowerCase();
    return anyOriginPaths.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`));
  };

  return (req, res, next) => {
    const origin = req.header('origin');

    if (isAnyOrigin(req.path)) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', ANY_ORIGIN_EXPOSED_HEADERS);
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Max-Age', maxAge);
      }
    } else if (origin) {
      res.vary('Origin');
    }

    if (origin && !isAnyOrigin(req.path) && isOriginAllowed(origin, options)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
        res.setHeader('Access-Control-Allow-Headers', allowedHeaders);
        res.setHeader('Access-Control-Max-Age', maxAge);
      }
    }

    if (req.method === 'OPTIONS' && req.header('access-control-request-method')) {
      res.status(204).end();
      return;
    }
    next();
  };
}
