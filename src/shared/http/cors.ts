import type { RequestHandler } from 'express';

export interface CorsOptions {
  /** Exact origins (scheme://host[:port]) allowed to call the API with credentials. */
  allowedOrigins: readonly string[];
  /** Also allow any http(s)://localhost or 127.0.0.1 origin (development convenience). */
  allowLocalhost: boolean;
  /** Seconds a browser may cache a preflight result. */
  maxAgeSeconds?: number;
}

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type, X-Mock-User';
const EXPOSED_HEADERS = 'Location';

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

  return (req, res, next) => {
    const origin = req.header('origin');
    if (origin) res.vary('Origin');

    if (origin && isOriginAllowed(origin, options)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Expose-Headers', EXPOSED_HEADERS);
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
        res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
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
