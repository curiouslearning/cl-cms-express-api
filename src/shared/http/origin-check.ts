import type { RequestHandler } from 'express';
import { findCurrentUser } from '@/shared/auth/auth';
import { isOriginAllowed, type CorsOptions } from './cors';
import { ForbiddenError } from './errors';

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** `scheme://host[:port]` of an http(s) URL, or undefined for `null`, other schemes and unparsable values. */
const originOf = (value: string): URL | undefined => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
};

export interface TrustedOriginOptions {
  cors: Pick<CorsOptions, 'allowedOrigins' | 'allowLocalhost'>;
  /** PUBLIC_API_BASE: the CMS's public origin (in the deployed stack, also the web app's). */
  publicApiBase?: string | undefined;
}

/**
 * Spec 068 (Git Issue #68): runs after `requireAuth`. A change (`POST`, `PUT`, `PATCH`, `DELETE`) made with the session
 * cookie and carrying an `Origin` header must come from a trusted origin: the request's own host, `PUBLIC_API_BASE`, or
 * the CORS allowlist (with localhost outside production). Otherwise 403, before the route runs. A missing `Origin`, a
 * read and a bearer token are not checked: only a browser carries the session cookie for someone, and browsers send
 * `Origin` on every cross-origin change.
 */
export function requireTrustedOrigin({ cors, publicApiBase }: TrustedOriginOptions): RequestHandler {
  const publicOrigin = publicApiBase === undefined ? undefined : originOf(publicApiBase)?.origin;
  return (req, _res, next) => {
    const origin = req.header('origin');
    if (origin === undefined || !CHANGES.has(req.method) || findCurrentUser(req)?.credential !== 'session') {
      next();
      return;
    }
    const url = originOf(origin);
    const host = req.header('host')?.toLowerCase();
    const trusted =
      url !== undefined &&
      ((host !== undefined && url.host === host) || url.origin === publicOrigin || isOriginAllowed(url.origin, { ...cors }));
    if (!trusted) throw new ForbiddenError("This change must come from the CMS's own site");
    next();
  };
}
