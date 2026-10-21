import { generateKeyPairSync } from 'node:crypto';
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
  tokenWith,
  validClaims,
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
    else if (failure === 'holds an EC key as the default key') {
      const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' });
      server.publish({ [GOOGLE_TEST_KID]: ec.toString() });
    } else if (failure === 'cannot be reached') server.fail('network');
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
    await verify(tokenWith(phrase, email));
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

  then('a server error other than UnauthorizedError should be raised', () => {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).not.toBe('UnauthorizedError');
    expect(identity).toBeUndefined();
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
