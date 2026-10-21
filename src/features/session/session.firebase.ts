import { createPublicKey, type KeyObject } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ServiceUnavailableError, UnauthorizedError } from '@/shared/http/errors';

/**
 * Google's public certificates for Firebase ID tokens (`{ kid: PEM }`), as Firebase documents for verifying ID tokens
 * with a third-party JWT library. No service-account key is needed.
 */
export const FIREBASE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
/** Allowed clock difference between Google and this server for `exp`, `iat` and `auth_time`. */
export const CLOCK_TOLERANCE_SECONDS = 60;
/** A key id missing from fresh keys refetches them at most this often (an unknown kid is almost always forged). */
export const KEY_REFETCH_COOLDOWN_MS = 60_000;
/**
 * After the keys expire, how long the last ones stay usable while Google cannot be reached (a refresh failed). Google
 * publishes keys hours before using them and keeps them long after, so a few hours of grace stays safe.
 */
export const KEY_GRACE_MS = 6 * 3_600_000;
/** How long fetches back off after a failed one (the same 60 s as for unknown key ids). */
export const KEY_FETCH_BACKOFF_MS = KEY_REFETCH_COOLDOWN_MS;
/** How long keys are kept when Google's answer has no `Cache-Control: max-age`. */
export const DEFAULT_KEY_MAX_AGE_MS = 3_600_000;
const FETCH_TIMEOUT_MS = 5_000;
/** Firebase's own limit on a uid. */
const MAX_UID_LENGTH = 128;

/** The part of `fetch` the key store uses (injected in tests: no test reaches Google). */
export type KeyFetch = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; headers: { get: (name: string) => string | null }; json: () => Promise<unknown> }>;

export interface GoogleKeyStore {
  /** The public key for `kid`; undefined when Google does not publish it. Throws ServiceUnavailableError. */
  getKey: (kid: string) => Promise<KeyObject | undefined>;
}

export interface GoogleKeyStoreOptions {
  fetch?: KeyFetch;
  /** Milliseconds since the epoch. */
  now?: () => number;
  url?: string;
}

const maxAgeMs = (cacheControl: string | null): number => {
  const match = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? '');
  return match?.[1] === undefined ? DEFAULT_KEY_MAX_AGE_MS : Number(match[1]) * 1000;
};

const parseKeys = (body: unknown): Map<string, KeyObject> => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('not a key document');
  const keys = new Map<string, KeyObject>();
  for (const [kid, pem] of Object.entries(body)) {
    if (typeof pem !== 'string') throw new Error(`key ${kid} is not a PEM string`);
    // Accepts an X.509 certificate (what Google publishes) or a SPKI public key.
    keys.set(kid, createPublicKey(pem));
  }
  return keys;
};

/** Google's signing keys, cached for the answer's max-age; concurrent callers share one fetch. */
export function createGoogleKeyStore({
  fetch = (url, init) => globalThis.fetch(url, init),
  now = () => Date.now(),
  url = FIREBASE_CERTS_URL,
}: GoogleKeyStoreOptions = {}): GoogleKeyStore {
  let keys = new Map<string, KeyObject>();
  let expiresAt = 0;
  let lastFetchAt = Number.NEGATIVE_INFINITY;
  /** Set when a fetch fails: no new fetch before it. */
  let retryAfter = Number.NEGATIVE_INFINITY;
  let inFlight: Promise<boolean> | undefined;

  /** Resolves true when the keys were refreshed, false when Google could not be reached (backs off). */
  const load = async (): Promise<boolean> => {
    lastFetchAt = now();
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
      const fresh = parseKeys(await response.json());
      keys = fresh;
      expiresAt = now() + maxAgeMs(response.headers.get('cache-control'));
      return true;
    } catch {
      retryAfter = now() + KEY_FETCH_BACKOFF_MS;
      return false;
    }
  };

  /** The last keys, while they are fresh or within the grace period after a failed refresh. */
  const lastKeys = (kid: string): KeyObject | undefined => {
    if (now() >= expiresAt + KEY_GRACE_MS) {
      throw new ServiceUnavailableError('Google sign-in keys are unavailable. Retry later');
    }
    return keys.get(kid);
  };

  const refresh = (): Promise<boolean> => {
    inFlight ??= load().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };

  return {
    getKey: async (kid) => {
      const fresh = now() < expiresAt;
      if (fresh && keys.has(kid)) return keys.get(kid);
      if (fresh && now() - lastFetchAt < KEY_REFETCH_COOLDOWN_MS) return undefined;
      // Backing off after a failed fetch: no request reaches Google, the last keys serve within the grace period.
      if (now() < retryAfter) return lastKeys(kid);
      return (await refresh()) ? keys.get(kid) : lastKeys(kid);
    },
  };
}

/** Who a verified ID token says the caller is. */
export interface FirebaseIdentity {
  uid: string;
  /** Trimmed and lower-cased. */
  email: string;
  name: string | null;
  picture: string | null;
}

/** Verifies a Firebase ID token; throws UnauthorizedError (rejected) or ServiceUnavailableError (keys). */
export type IdTokenVerifier = (idToken: string) => Promise<FirebaseIdentity>;

export interface FirebaseVerifierOptions {
  projectId: string;
  /** Identity Platform tenant the token must belong to; null = the token must have no tenant. */
  tenantId: string | null;
  keys: GoogleKeyStore;
  now?: () => Date;
}

const reject = (reason: string): UnauthorizedError => new UnauthorizedError(`Invalid ID token: ${reason}`);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const optionalString = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export function createFirebaseIdTokenVerifier({
  projectId,
  tenantId,
  keys,
  now = () => new Date(),
}: FirebaseVerifierOptions): IdTokenVerifier {
  const issuer = `https://securetoken.google.com/${projectId}`;

  return async (idToken) => {
    const decoded = jwt.decode(idToken, { complete: true });
    if (!decoded) throw reject('not a JWT');
    const { alg, kid } = decoded.header;
    if (alg !== 'RS256') throw reject('the algorithm must be RS256');
    if (typeof kid !== 'string' || kid === '') throw reject('no key id');
    const key = await keys.getKey(kid);
    if (!key) throw reject('unknown key id');

    const nowSeconds = Math.floor(now().getTime() / 1000);
    let verified: unknown;
    try {
      verified = jwt.verify(idToken, key, {
        algorithms: ['RS256'],
        audience: projectId,
        issuer,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        clockTimestamp: nowSeconds,
      });
    } catch (error: unknown) {
      if (error instanceof jwt.JsonWebTokenError) throw reject(error.message);
      throw error;
    }
    if (!isRecord(verified)) throw reject('no claims');
    const claims = verified;
    const latest = nowSeconds + CLOCK_TOLERANCE_SECONDS;

    // jsonwebtoken accepts an `aud` list that contains the project; Firebase always sends one string.
    if (typeof claims['aud'] !== 'string') throw reject('the audience must be one project id');
    if (typeof claims['exp'] !== 'number') throw reject('no expiry');
    if (typeof claims['iat'] !== 'number' || claims['iat'] > latest) throw reject('issued in the future or no issue time');
    if (typeof claims['auth_time'] !== 'number' || claims['auth_time'] > latest) {
      throw reject('authenticated in the future or no auth time');
    }
    const sub = claims['sub'];
    if (typeof sub !== 'string' || sub === '' || sub.length > MAX_UID_LENGTH) throw reject('invalid subject');
    const email = typeof claims['email'] === 'string' ? claims['email'].trim().toLowerCase() : '';
    if (email === '') throw reject('no email');
    if (claims['email_verified'] !== true) throw reject('the email is not verified');
    const firebase = claims['firebase'];
    if (!isRecord(firebase)) throw reject('no firebase claim');
    if (firebase['sign_in_provider'] !== 'google.com') throw reject('not a Google sign-in');
    const tenant = firebase['tenant'];
    if (tenantId === null ? tenant !== undefined : tenant !== tenantId) throw reject('wrong tenant');

    return { uid: sub, email, name: optionalString(claims['name']), picture: optionalString(claims['picture']) };
  };
}
