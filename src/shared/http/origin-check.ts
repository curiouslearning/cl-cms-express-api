import type { RequestHandler } from 'express';
import { findCurrentUser } from '@/shared/auth/auth';
import { isOriginAllowed, type CorsOptions } from './cors';
import { ForbiddenError } from './errors';

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const REFUSED = "This change must come from the CMS's own site";
const SAME_SITE_VALUES = new Set(['same-origin', 'none']);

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
 * cookie and carrying an `Origin` header must come from a trusted origin: the request's own scheme and host (the scheme
 * honours trust proxy), `PUBLIC_API_BASE`, or the CORS allowlist (with localhost outside production). Otherwise 403,
 * before the route runs. Without `Origin`, a `Sec-Fetch-Site` other than `same-origin` or `none` is refused too; a change
 * with neither header, a read and a bearer token are not checked: only a browser carries the session cookie for
 * someone, and browsers send `Origin` on every cross-origin change.
 */
export function requireTrustedOrigin({ cors, publicApiBase }: TrustedOriginOptions): RequestHandler {
  const publicOrigin = publicApiBase === undefined ? undefined : originOf(publicApiBase)?.origin;
  return (req, _res, next) => {
    if (!CHANGES.has(req.method) || findCurrentUser(req)?.credential !== 'session') {
      next();
      return;
    }
    const origin = req.header('origin');
    if (origin === undefined) {
      // No Origin: a browser that sends Fetch Metadata still says where the request came from. An allow-list: only
      // `same-origin` and `none` (a user-initiated navigation) pass, or no header at all; any other value is refused.
      const site = req.header('sec-fetch-site');
      if (site !== undefined && !SAME_SITE_VALUES.has(site.trim().toLowerCase())) throw new ForbiddenError(REFUSED);
      next();
      return;
    }
    const url = originOf(origin);
    const host = req.header('host');
    // The request's own origin: its scheme (`req.protocol` honours trust proxy, so X-Forwarded-Proto behind a load
    // balancer) and its Host. `http://host` is not the HTTPS API's own origin.
    const ownOrigin = host === undefined ? undefined : originOf(`${req.protocol}://${host}`)?.origin;
    const trusted =
      url !== undefined &&
      ((ownOrigin !== undefined && url.origin === ownOrigin) ||
        url.origin === publicOrigin ||
        isOriginAllowed(url.origin, { ...cors }));
    if (!trusted) throw new ForbiddenError(REFUSED);
    next();
  };
}
