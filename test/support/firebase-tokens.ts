import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import type { KeyFetch } from '@/features/session';

/**
 * Stand-ins for Google's securetoken keys and Firebase ID tokens (spec 012). Keys are generated in-process; nothing
 * reaches Google.
 */
export const TEST_FIREBASE = {
  projectId: 'cl-cms-test-project',
  apiKey: 'test-web-api-key',
  authDomain: 'cl-cms-test-project.firebaseapp.com',
} as const;

/** The clock every Firebase scenario runs at. */
export const FIREBASE_TEST_NOW = new Date('2026-10-21T12:00:00.000Z');
const nowSeconds = (): number => Math.floor(FIREBASE_TEST_NOW.getTime() / 1000);

export interface TestKey {
  kid: string;
  privateKey: KeyObject;
  /** SPKI PEM, as served in the fake key document. */
  publicPem: string;
}

const keyCache = new Map<string, TestKey>();

/** An RSA key pair per name, generated once per test file. */
export const testKey = (kid: string): TestKey => {
  let key = keyCache.get(kid);
  if (!key) {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    key = { kid, privateKey: pair.privateKey, publicPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() };
    keyCache.set(kid, key);
  }
  return key;
};

/** The key Google "publishes" by default. */
export const GOOGLE_TEST_KID = 'google-test-key-1';

export type Claims = Record<string, unknown>;

/** Valid claims for `email` at FIREBASE_TEST_NOW; `tenant` adds `firebase.tenant`. */
export const validClaims = (email: string, tenant?: string): Claims => ({
  iss: `https://securetoken.google.com/${TEST_FIREBASE.projectId}`,
  aud: TEST_FIREBASE.projectId,
  sub: 'uid-123',
  iat: nowSeconds() - 60,
  exp: nowSeconds() + 3540,
  auth_time: nowSeconds() - 120,
  email,
  email_verified: true,
  name: 'Amy Example',
  picture: 'https://example.org/amy.png',
  firebase: { sign_in_provider: 'google.com', identities: { 'google.com': ['1234'] }, ...(tenant ? { tenant } : {}) },
});

const base64url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token with any header and no real signature (alg `none`, HS256 tricks). */
export const unsignedToken = (header: Record<string, unknown>, claims: Claims, signature = ''): string =>
  `${base64url(header)}.${base64url(claims)}.${signature}`;

/**
 * RS256 token signed by `kid`'s private key (default: Google's test key), with `kid` in the header. Signed by hand so
 * the claims are exactly what the token holds (jsonwebtoken's `sign` would add `iat`).
 */
export const signToken = (claims: Claims, kid = GOOGLE_TEST_KID, signer: KeyObject = testKey(kid).privateKey): string => {
  const input = `${base64url({ alg: 'RS256', typ: 'JWT', kid })}.${base64url(claims)}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), signer).toString('base64url')}`;
};

export interface FakeKeyServer {
  fetch: KeyFetch;
  /** Number of key document requests so far. */
  calls: () => number;
  publish: (document: unknown, cacheControl?: string | null) => void;
  fail: (how: 'network' | 'http-500') => void;
}

/** Serves a key document like Google's (`{ kid: PEM }`); starts with GOOGLE_TEST_KID and `max-age=21600`. */
export function createFakeKeyServer(): FakeKeyServer {
  let calls = 0;
  let document: unknown = { [GOOGLE_TEST_KID]: testKey(GOOGLE_TEST_KID).publicPem };
  let cacheControl: string | null = 'public, max-age=21600, must-revalidate, no-transform';
  let failure: 'network' | 'http-500' | undefined;
  return {
    calls: () => calls,
    publish: (next, control = 'public, max-age=21600') => {
      document = next;
      cacheControl = control;
      failure = undefined;
    },
    fail: (how) => {
      failure = how;
    },
    fetch: () => {
      calls += 1;
      if (failure === 'network') return Promise.reject(new TypeError('fetch failed'));
      const body = structuredClone(document);
      const ok = failure !== 'http-500';
      return Promise.resolve({
        ok,
        status: ok ? 200 : 500,
        headers: { get: (name: string) => (name.toLowerCase() === 'cache-control' ? cacheControl : null) },
        json: () => Promise.resolve(body),
      });
    },
  };
}
