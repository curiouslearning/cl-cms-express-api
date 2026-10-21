import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { ROLES, type Role } from '@/shared/auth/auth';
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

  beforeEach(() => {
    repository = createMockSessionsRepository();
    allowlist = new Map();
    sessionId = undefined;
    previousId = undefined;
    error = undefined;
    service = createSessionService({
      repository,
      provider: 'mock',
      findAllowlisted: (email) => Promise.resolve(allowlist.get(email)),
      listAllowlisted: () => Promise.resolve([...allowlist.values()]),
      now: () => new Date('2026-10-02T08:00:00.000Z'),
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
        allowlist.set(email, { email, role: asRole(args[i + 1] ?? '') });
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

  when('the session is signed out', async () => {
    await service.signOut(sessionId);
  });

  then(/^the session should resolve to "(.*)" with role "(.*)"$/, async (email: string, role: string) => {
    expect(error).toBeUndefined();
    expect(await resolve(sessionId)).toEqual({ email, role, credential: 'session', profile: { name: null, picture: null } });
  });

  given(
    /^a stored session for "(.*)" named "(.*)" with the picture "(.*)"$/,
    async (email: string, name: string, picture: string) => {
      sessionId = 'stored-session';
      await repository.insert({ id: sessionId, email, createdAt: new Date('2026-10-02T08:00:00.000Z'), name, picture });
    },
  );

  const whoAmIForSession = async () => service.whoAmI(await resolve(sessionId)).user;

  then(
    /^who-am-I for that session should report "(.*)" named "(.*)" with the picture "(.*)"$/,
    async (email: string, name: string, picture: string) => {
      expect(await whoAmIForSession()).toMatchObject({ email, name, picture });
    },
  );

  then(/^who-am-I for that session should report "(.*)" with no name and no picture$/, async (email: string) => {
    expect(await whoAmIForSession()).toMatchObject({ email, name: null, picture: null });
  });

  then(/^the session id should be at least (\d+) characters of base64url$/, (length: string) => {
    expect(sessionId).toMatch(new RegExp(`^[A-Za-z0-9_-]{${length},}$`));
  });

  then('the previous session should no longer resolve', async () => {
    expect(await resolve(previousId)).toBeNull();
  });

  then('the session should no longer resolve', async () => {
    expect(await resolve(sessionId)).toBeNull();
  });

  then(/^a (\w+) should be raised$/, (name: string) => {
    expectErrorNamed(error, name);
  });

  then(/^an anonymous caller should be reported as signed out with provider "(.*)"$/, (provider: string) => {
    expect(service.whoAmI(null)).toEqual({ authenticated: false, provider, user: null });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'session.service.feature'))], [steps]);
