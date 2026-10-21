import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { KeyObject } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import {
  createFakeKeyServer,
  FIREBASE_TEST_NOW,
  GOOGLE_TEST_KID,
  signToken,
  TEST_FIREBASE,
  testKey,
  unsignedToken,
  validClaims,
  type Claims,
  type FakeKeyServer,
} from '@test/support/firebase-tokens';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { repoRoot } from '@test/support/bash';
import { featurePath } from '@test/support/test-app';
import {
  createFirebaseIdTokenVerifier,
  createGoogleKeyStore,
  type FirebaseIdentity,
  type GoogleKeyStore,
  type IdTokenVerifier,
} from '../session.firebase';

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000);

/** One claim or header change per Gherkin phrase. */
const change = (phrase: string, email: string): string => {
  const claims = validClaims(email);
  const now = seconds(FIREBASE_TEST_NOW);
  const firebase = claims['firebase'] as Claims;
  const withClaims = (patch: Claims): string => signToken({ ...claims, ...patch });
  const without = (name: string): string => signToken(Object.fromEntries(Object.entries(claims).filter(([key]) => key !== name)));
  const tenant = /^the tenant "(.*)"$/.exec(phrase);
  if (tenant) return withClaims({ firebase: { ...firebase, tenant: tenant[1] } });
  const provider = /^the sign-in provider "(.*)"$/.exec(phrase);
  if (provider) return withClaims({ firebase: { ...firebase, sign_in_provider: provider[1] } });
  const header = { alg: 'RS256', typ: 'JWT', kid: GOOGLE_TEST_KID };
  const table: Record<string, () => string> = {
    'an expiry 59 seconds ago': () => withClaims({ exp: now - 59 }),
    'an expiry 61 seconds ago': () => withClaims({ exp: now - 61 }),
    'an issue time 59 seconds ahead': () => withClaims({ iat: now + 59 }),
    'an issue time 61 seconds ahead': () => withClaims({ iat: now + 61 }),
    'an auth time 59 seconds ahead': () => withClaims({ auth_time: now + 59 }),
    'an auth time 61 seconds ahead': () => withClaims({ auth_time: now + 61 }),
    'no expiry': () => without('exp'),
    'no issue time': () => without('iat'),
    'no auth time': () => without('auth_time'),
    'the issuer of another project': () => withClaims({ iss: 'https://securetoken.google.com/another-project' }),
    'the audience of another project': () => withClaims({ aud: 'another-project' }),
    'an empty subject': () => withClaims({ sub: '' }),
    'no subject': () => without('sub'),
    'a subject of 129 characters': () => withClaims({ sub: 'u'.repeat(129) }),
    'no email': () => without('email'),
    'an empty email': () => withClaims({ email: '  ' }),
    'an unverified email': () => withClaims({ email_verified: false }),
    'an email verification flag "true"': () => withClaims({ email_verified: 'true' }),
    'no email verification flag': () => without('email_verified'),
    'no firebase claim': () => without('firebase'),
    'no tenant': () => signToken(claims),
    'no name and no picture': () => {
      const rest = { ...claims };
      delete rest['name'];
      delete rest['picture'];
      return signToken(rest);
    },
    'a foreign signature': () => signToken(claims, GOOGLE_TEST_KID, testKey('attacker').privateKey),
    'the algorithm HS256': () => unsignedToken({ ...header, alg: 'HS256' }, claims, 'c2lnbmF0dXJl'),
    'the algorithm none': () => unsignedToken({ ...header, alg: 'none' }, claims),
    'an unknown key id': () => signToken(claims, 'unpublished-key'),
    'no key id': () => unsignedToken({ alg: 'RS256', typ: 'JWT' }, claims, 'c2lnbmF0dXJl'),
  };
  const build = table[phrase];
  if (!build) throw new Error(`Unknown token change "${phrase}"`);
  return build();
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let server: FakeKeyServer;
  let clock: number;
  let keys: GoogleKeyStore;
  let verifier: IdTokenVerifier;
  let identity: FirebaseIdentity | undefined;
  let identities: FirebaseIdentity[];
  let error: unknown;

  const buildVerifier = (tenantId: string | null): void => {
    keys = createGoogleKeyStore({ fetch: server.fetch, now: () => clock });
    verifier = createFirebaseIdTokenVerifier({
      projectId: TEST_FIREBASE.projectId,
      tenantId,
      keys,
      now: () => new Date(clock),
    });
  };

  beforeEach(() => {
    clock = FIREBASE_TEST_NOW.getTime();
    identity = undefined;
    identities = [];
    error = undefined;
  });

  const verify = async (token: string): Promise<void> => {
    identity = undefined;
    error = await captureError(async () => {
      identity = await verifier(token);
    });
  };

  given('Google publishes its signing keys', () => {
    server = createFakeKeyServer();
  });

  given(/^Google publishes its signing keys with (?:"(.*)"|no cache header)$/, (control: string | undefined) => {
    server.publish({ [GOOGLE_TEST_KID]: testKey(GOOGLE_TEST_KID).publicPem }, control ?? null);
  });

  given('a Firebase verifier for the project without a tenant', () => {
    buildVerifier(null);
  });

  given(/^a Firebase verifier for the project with the tenant "(.*)"$/, (tenant: string) => {
    buildVerifier(tenant);
  });

  given(/^Google's key document (.*)$/, (failure: string) => {
    const cert = (kid: string) => ({ [kid]: readFileSync(path.join(repoRoot, 'test/support/fixtures/securetoken-test-cert.pem'), 'utf8') });
    const certKid = /^holds the test certificate as "(.*)"$/.exec(failure);
    if (certKid) server.publish(cert(certKid[1] ?? ''));
    else if (failure === 'cannot be reached') server.fail('network');
    else if (failure === 'answers HTTP 500') server.fail('http-500');
    else if (failure === 'is a list') server.publish([testKey(GOOGLE_TEST_KID).publicPem]);
    else if (failure === 'holds a number instead of a key') server.publish({ [GOOGLE_TEST_KID]: 42 });
    else if (failure === 'holds text that is not a key') server.publish({ [GOOGLE_TEST_KID]: 'not a pem' });
    else throw new Error(`Unknown key document "${failure}"`);
  });

  when(/^a valid token for "([^"]*)" is verified$/, async (email: string) => {
    await verify(signToken(validClaims(email)));
  });

  when(/^a valid token for "(.*)" signed with "(.*)" is verified$/, async (email: string, kid: string) => {
    await verify(signToken(validClaims(email), kid));
  });

  when(/^a token for "([^"]*)" with (.*) is verified$/, async (email: string, phrase: string) => {
    await verify(change(phrase, email));
  });

  when(/^the token "(.*)" is verified$/, async (token: string) => {
    await verify(token);
  });

  when(/^(\d+) valid tokens for "([^"]*)" are verified at the same time$/, async (count: string, email: string) => {
    identities = await Promise.all(Array.from({ length: Number(count) }, () => verifier(signToken(validClaims(email)))));
  });

  and(/^(\d+) seconds pass$/, (count: string) => {
    clock += Number(count) * 1000;
  });

  and(/^Google rotates to the key "(.*)"$/, (kid: string) => {
    server.publish({ [kid]: testKey(kid).publicPem });
  });

  then(
    /^the identity should be "(.*)" with uid "(.*)", name "(.*)" and picture "(.*)"$/,
    (email: string, uid: string, name: string, picture: string) => {
      expect(error).toBeUndefined();
      expect(identity).toEqual({ uid, email, name, picture });
    },
  );

  then(/^the identity should be "([^"]*)"$/, (email: string) => {
    expect(error).toBeUndefined();
    expect(identity?.email).toBe(email);
  });

  then('the identity should have no name and no picture', () => {
    expect(error).toBeUndefined();
    expect(identity).toMatchObject({ name: null, picture: null });
  });

  then('it should be rejected as unauthenticated', () => {
    expectErrorNamed(error, 'UnauthorizedError');
    expect(identity).toBeUndefined();
  });

  then(/^the outcome should be (accepted|unauthenticated)$/, (outcome: string) => {
    if (outcome === 'accepted') expect(error).toBeUndefined();
    else expectErrorNamed(error, 'UnauthorizedError');
  });

  then(/^a (\w+) should be raised$/, (name: string) => {
    expectErrorNamed(error, name);
  });

  then('all of them should be accepted', () => {
    expect(identities.map((one) => one.email)).toEqual(['amy@example.org', 'amy@example.org', 'amy@example.org']);
  });

  then(/^the keys should have been fetched (\d+) times?$/, (count: string) => {
    expect(server.calls()).toBe(Number(count));
  });

  then(/^the key "(.*)" should be an RSA public key$/, async (kid: string) => {
    const key: KeyObject | undefined = await keys.getKey(kid);
    expect([key?.type, key?.asymmetricKeyType]).toEqual(['public', 'rsa']);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'session.firebase.service.feature'))], [steps]);
