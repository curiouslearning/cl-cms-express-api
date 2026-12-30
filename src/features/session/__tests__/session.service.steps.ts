import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { ROLES, type Role } from '@/shared/auth/auth';
import { UnauthorizedError } from '@/shared/http/errors';
import { createMockSessionsRepository } from '../session.repository.mock';
import type { SessionsRepository } from '../session.repository';
import { createSessionService, type AllowlistedUser, type SessionService } from '../session.service';

const asRole = (value: string): Role => {
  const role = ROLES.find((r) => r === value);
  if (!role) throw new Error(`Unknown role ${value}`);
  return role;
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let allowlist: Map<string, AllowlistedUser>;
  let service: SessionService;
  let sessionId: string | undefined;
  let previousId: string | undefined;
  let error: unknown;
  let repository: SessionsRepository;
  let clock: Date;
  let renewed: boolean | undefined;
  const DAY = 86_400_000;

  beforeEach(() => {
    repository = createMockSessionsRepository();
    allowlist = new Map();
    sessionId = undefined;
    previousId = undefined;
    error = undefined;
    renewed = undefined;
    clock = new Date('2026-10-02T08:00:00.000Z');
    service = createSessionService({
      repository,
      provider: 'mock',
      findAllowlisted: (email) => Promise.resolve(allowlist.get(email)),
      listAllowlisted: () => Promise.resolve([...allowlist.values()]),
      now: () => clock,
    });
  });

  const signIn = async (input: { email: string } | { role: Role }, previous?: string): Promise<void> => {
    error = await captureError(async () => {
      sessionId = (await service.signIn(input, previous)).sessionId;
    });
  };

  const resolve = (id: string | undefined) => (id ? service.resolve(id) : Promise.resolve(null));

  given(
    /^the allowlist holds "(.*)" as "(.*)", "(.*)" as "(.*)" and "(.*)" as "(.*)"$/,
    (...args: string[]) => {
      for (let i = 0; i < args.length; i += 2) {
        const email = args[i] ?? '';
        allowlist.set(email, { id: `id-${email}`, email, role: asRole(args[i + 1] ?? ''), createdAt: new Date('2026-01-01T00:00:00.000Z') });
      }
    },
  );

  given(/^"(.*)" has signed in by email$/, async (email: string) => {
    await signIn({ email });
    previousId = sessionId;
  });

  when(/^"(.*)" signs in by email$/, async (email: string) => {
    await signIn({ email: email.toLowerCase() });
  });

  when(/^"(.*)" signs in by email with the previous session$/, async (email: string) => {
    await signIn({ email }, previousId);
  });

  when(/^someone signs in with the role "(.*)"$/, async (role: string) => {
    await signIn({ role: asRole(role) });
  });

  when(/^"(.*)" is removed from the allowlist$/, (email: string) => {
    allowlist.delete(email);
  });

  when(/^the allowlist entry of "(.*)" is added again after that session$/, (email: string) => {
    const user = allowlist.get(email);
    if (!user) throw new Error(`${email} is not on the test allowlist`);
    // The service's clock reads 2026-10-02T08:00, so the session was stored then; a re-add resets createdAt.
    allowlist.set(email, { ...user, createdAt: new Date('2026-10-02T09:00:00.000Z') });
  });

  when('the session is signed out', async () => {
    await service.signOut(sessionId);
  });

  then(/^the session should resolve to "(.*)" with role "(.*)"$/, async (email: string, role: string) => {
    expect(error).toBeUndefined();
    expect(await resolve(sessionId)).toEqual({ id: `id-${email}`, email, role, credential: 'session', profile: { name: null, picture: null } });
  });

  given(
    /^a stored session for "(.*)" named "(.*)" with the picture "(.*)"$/,
    async (email: string, name: string, picture: string) => {
      sessionId = 'stored-session';
      await repository.insert({ id: sessionId, email, createdAt: new Date('2026-10-02T08:00:00.000Z'), expiresAt: null, name, picture });
    },
  );

  const whoAmIForSession = async () => service.whoAmI(await resolve(sessionId)).user;

  then(
    /^who-am-I for that session should report "(.*)" named "(.*)" with the picture "(.*)"$/,
    async (email: string, name: string, picture: string) => {
      expect(await whoAmIForSession()).toMatchObject({ id: `id-${email}`, email, name, picture });
    },
  );

  then(/^who-am-I for that session should report "(.*)" with no name and no picture$/, async (email: string) => {
    expect(await whoAmIForSession()).toMatchObject({ email, name: null, picture: null });
  });

  then(/^the session id should be at least (\d+) characters of base64url$/, (length: string) => {
    expect(sessionId).toMatch(new RegExp(`^[A-Za-z0-9_-]{${length},}$`));
  });

  when(/^(\d+) (day|days|hours|minutes) pass(?:es)?$/, (count: string, unit: string) => {
    const ms = { day: DAY, days: DAY, hours: 3_600_000, minutes: 60_000 }[unit] ?? 0;
    clock = new Date(clock.getTime() + Number(count) * ms);
  });

  when('the session is renewed', async () => {
    renewed = await service.renew(sessionId ?? '');
  });

  then(/^the renewal should report (true|false)$/, (expected: string) => {
    expect(renewed).toBe(expected === 'true');
  });

  then(/^the session should end (\d+) days after now$/, async (days: string) => {
    const row = await repository.findById(sessionId ?? '');
    expect(row?.expiresAt?.toISOString()).toBe(new Date(clock.getTime() + Number(days) * DAY).toISOString());
  });

  then('the stored session should be gone', async () => {
    expect(await repository.findById(sessionId ?? '')).toBeUndefined();
  });

  given(/^a session of "(.*)" without a stored end, created (\d+) days ago$/, async (email: string, days: string) => {
    sessionId = 'old-session';
    const createdAt = new Date(clock.getTime() - Number(days) * DAY);
    await repository.insert({ id: sessionId, email, createdAt, expiresAt: null, name: null, picture: null });
  });

  then('the previous session should no longer resolve', async () => {
    expect(await resolve(previousId)).toBeNull();
  });

  then('the session should no longer resolve', async () => {
    expect(await resolve(sessionId)).toBeNull();
  });

  const firebaseConfig = { apiKey: 'key', authDomain: 'cms-test.firebaseapp.com', projectId: 'cms-test', tenantId: null };

  given(
    /^Firebase sign-in, whose verifier accepts the token "(.*)" as "(.*)" named "(.*)"$/,
    (accepted: string, email: string, name: string) => {
      service = createSessionService({
        repository,
        provider: 'firebase',
        findAllowlisted: (candidate) => Promise.resolve(allowlist.get(candidate)),
        listAllowlisted: () => Promise.resolve([...allowlist.values()]),
        firebase: {
          config: firebaseConfig,
          verifyIdToken: (token) =>
            token === accepted
              ? Promise.resolve({ uid: 'uid-1', email, name, picture: 'https://example.org/amy.png' })
              : Promise.reject(new UnauthorizedError('Invalid ID token: forged')),
        },
      });
    },
  );

  when(/^the token "(.*)" signs in( with the previous session)?$/, async (token: string, withPrevious?: string) => {
    error = await captureError(async () => {
      sessionId = (await service.signInWithIdToken(token, withPrevious ? previousId : undefined)).sessionId;
    });
  });

  then(/^an anonymous caller should be reported as signed out with the Firebase config of project "(.*)"$/, (projectId: string) => {
    expect(service.whoAmI(null)).toEqual({
      authenticated: false,
      provider: 'firebase',
      user: null,
      firebase: { ...firebaseConfig, projectId },
    });
  });

  then('creating a Firebase sign-in service without settings should fail', () => {
    expect(() =>
      createSessionService({
        repository,
        provider: 'firebase',
        findAllowlisted: () => Promise.resolve(undefined),
        listAllowlisted: () => Promise.resolve([]),
      }),
    ).toThrow(/Firebase settings/);
  });

  then(/^an? (\w+) should be raised$/, (name: string) => {
    expectErrorNamed(error, name);
  });

  then(/^who-am-I for a caller with the role "(.*)" should report no permission$/, (role: string) => {
    const user = { id: 'c2000000-0000-4000-8000-000000000061', email: 'reviewer@example.org', role: asRole(role), credential: 'session' as const };
    expect(service.whoAmI(user).user?.permissions).toEqual({ canUpload: false, canEdit: false, canManageUsers: false, canAddReviewers: false, canUseReviewAssignments: false });
  });

  const permissionsWhen = (state: string, role: string) => {
    const switched = createSessionService({
      repository,
      provider: 'mock',
      findAllowlisted: () => Promise.resolve(undefined),
      listAllowlisted: () => Promise.resolve([]),
      reviewersEnabled: state === 'on',
    });
    const user = { id: 'c2000000-0000-4000-8000-000000000061', email: 'someone@example.org', role: asRole(role), credential: 'session' as const };
    return switched.whoAmI(user).user?.permissions;
  };
  then(/^with reviewer accounts switched (on|off), who-am-I for the role "(.*)" should say adding reviewers is (true|false)$/, (state: string, role: string, expected: string) => {
    expect(permissionsWhen(state, role)?.canAddReviewers).toBe(expected === 'true');
  });
  then(/^with reviewer accounts switched (on|off), who-am-I for the role "(.*)" should say using review assignments is (true|false)$/, (state: string, role: string, expected: string) => {
    expect(permissionsWhen(state, role)?.canUseReviewAssignments).toBe(expected === 'true');
  });

  then(/^an anonymous caller should be reported as signed out with provider "(.*)"$/, (provider: string) => {
    expect(service.whoAmI(null)).toEqual({ authenticated: false, provider, user: null });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'session.service.feature'))], [steps]);
