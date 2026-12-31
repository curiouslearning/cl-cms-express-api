import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { ROLES, type Role } from '@/shared/auth/auth';
import type { AccessChange } from '@/shared/http/stored';
import { MOCK_USER_IDS, MOCK_USERS } from '../users.fixtures';
import type { UsersRepository } from '../users.repository';
import { createMockUsersRepository } from '../users.repository.mock';
import { createUsersService, type SavedUser, type UsersService } from '../users.service';
import type { User } from '../users.types';
import { createUserSchema, listUsersQuerySchema, updateUserSchema } from '../users.validation';

const asRole = (value: string): Role => {
  const role = ROLES.find((r) => r === value);
  if (!role) throw new Error(`Unknown role ${value}`);
  return role;
};

const ADMIN = { id: MOCK_USER_IDS.admin, email: MOCK_USERS.admin };

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let clock: Date;
  let repository: UsersRepository;
  /** The same users as `repository`, never wrapped by `afterNextRead`: what an admin's page shows. */
  let stored: UsersRepository;
  let service: UsersService;
  let created: User | undefined;
  let error: unknown;
  let outcomes: PromiseSettledResult<SavedUser>[] = [];
  /** What the last add or change said about the person's access. */
  let access: AccessChange | null | undefined;
  let cleanupFails: boolean;
  let reported: string[];
  /** For each email, whether it was active at each onRemoved call. */
  let removals: Map<string, boolean[]>;
  let listed: User[] = [];
  /** The email and stored role of each deleteTokens call. */
  let tokensDeleted: string[];
  /** The languages of the CMS. */
  let languages: Set<string>;
  /** A language deleted right after the service looked whether it exists. */
  let deletedAfterCheck: string | undefined;

  beforeEach(() => {
    clock = new Date();
    created = undefined;
    error = undefined;
    access = undefined;
    removals = new Map();
    cleanupFails = false;
    reported = [];
    tokensDeleted = [];
    languages = new Set(['fr', 'es']);
    deletedAfterCheck = undefined;
    stored = createMockUsersRepository(undefined, { languageExists: (code) => Promise.resolve(languages.has(code)) });
    repository = stored;
    service = build(true);
  });

  const build = (reviewersEnabled: boolean): UsersService =>
    createUsersService({
      repository,
      reviewersEnabled,
      languageExists: (code) => {
        const exists = languages.has(code);
        if (code === deletedAfterCheck) languages.delete(code);
        return Promise.resolve(exists);
      },
      onRemoved: async (email) => {
        const active = (await repository.findByEmail(email))?.deactivatedAt === null;
        removals.set(email, [...(removals.get(email) ?? []), active]);
        if (cleanupFails) throw new Error('the token store is down');
      },
      deleteTokens: async (email) => {
        if (cleanupFails) throw new Error('the token store is down');
        tokensDeleted.push(`${email} ${(await repository.findByEmail(email))?.role ?? 'unknown'}`);
      },
      onCleanupFailed: (email) => {
        reported.push(email);
      },
      now: () => clock,
      generateId: () => 'c3000000-0000-4000-8000-000000000001',
    });

  given('reviewer accounts are switched off', () => {
    service = build(false);
  });

  given(/^the language "(.*)" is deleted right after the service checks it$/, (code: string) => {
    deletedAfterCheck = code;
  });

  given('the clean-up of tokens and sessions fails', () => {
    cleanupFails = true;
  });

  and(/^the clean-up failure for "(.*)" should have been reported$/, (email: string) => {
    expect(reported).toEqual([email]);
  });

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  given(/^"(.*)" is stored with the old auto-add manifest "(.*)"$/, async (email: string, manifest: string) => {
    const rows = (await stored.findAll()).map((row) => (row.email === email ? { ...row, autoAddManifest: manifest } : row));
    stored = createMockUsersRepository(rows);
    repository = stored;
    service = build(true);
  });

  then(/^the old auto-add column should be empty for "(.*)" and "(.*)" for "(.*)"$/, async (added: string, manifest: string, readded: string) => {
    expect((await repository.findByEmail(added))?.autoAddManifest).toBeNull();
    expect((await repository.findByEmail(readded))?.autoAddManifest).toBe(manifest);
  });

  given(/^"(.*)" has been removed$/, async (email: string) => {
    await service.remove(email, ADMIN);
  });

  when(/^"(.*)" adds "(.*)" as a "(.*)"$/, async (by: string, email: string, role: string) => {
    error = await captureError(async () => {
      created = (await service.create({ email, role: asRole(role), note: null }, { ...ADMIN, email: by })).user;
    });
  });

  const parsedLanguages = (json: string | undefined) => (json === undefined ? {} : { reviewLanguages: JSON.parse(json) as string[] });

  when(/^the admin adds "(.*)" as an? "(.*)" (?:reviewing (\[.*\])|with no review languages)$/, async (email: string, role: string, json?: string) => {
    error = await captureError(async () => {
      ({ access } = await service.create(createUserSchema.parse({ email, role, ...parsedLanguages(json) }), ADMIN));
    });
  });

  /** The role an up-to-date page shows, sent with every change (Git Issue #183). */
  const seenRole = async (email: string) => ({ expectedRole: (await stored.findByEmail(email))?.role });

  when(/^the admin changes "([^"]*)"(?: to "([^"]*)")?(?: reviewing (\[.*\]))?$/, async (email: string, role?: string, json?: string) => {
    error = await captureError(async () => {
      ({ access } = await service.update(email, updateUserSchema.parse({ ...(await seenRole(email)), ...(role === undefined ? {} : { role }), ...parsedLanguages(json) }), ADMIN));
    });
  });

  when(/^the admin notes "(.*)" on "(.*)"$/, async (note: string, email: string) => {
    error = await captureError(async () => {
      ({ access } = await service.update(email, updateUserSchema.parse({ ...(await seenRole(email)), note }), ADMIN));
    });
  });

  then(/^the access should have changed from (null|\{.*\}) to (null|\{.*\})$/, (before: string, after: string) => {
    expect(error).toBeUndefined();
    expect(access).toEqual({ before: JSON.parse(before) as unknown, after: JSON.parse(after) as unknown });
  });

  then('no access should have changed', () => {
    expect(error).toBeUndefined();
    expect(access).toBeNull();
  });

  when(/^the admin, who saw "([^"]*)" as an? "([^"]*)", changes them to "([^"]*)"$/, async (email: string, expectedRole: string, role: string) => {
    error = await captureError(() => service.update(email, updateUserSchema.parse({ role, expectedRole }), ADMIN));
  });

  when(/^the admin, who saw "([^"]*)" reviewing (\[.*\]), has them review (\[.*\])$/, async (email: string, seen: string, json: string) => {
    const languagesSeen = { reviewLanguages: JSON.parse(json) as string[], expectedReviewLanguages: JSON.parse(seen) as string[] };
    const input = updateUserSchema.parse({ ...(await seenRole(email)), ...languagesSeen });
    error = await captureError(() => service.update(email, input, ADMIN));
  });

  given(/^the stored review languages of the staff member "(.*)" are (\[.*\])$/, async (email: string, json: string) => {
    await repository.update(email, { reviewLanguages: JSON.parse(json) as string[] });
  });

  /** Runs `change` between the service's next read of a user and its write. */
  const afterNextRead = (change: (real: UsersRepository) => Promise<unknown>): void => {
    const real = repository;
    let changed = false;
    repository = {
      ...real,
      findByEmail: async (email) => {
        const row = await real.findByEmail(email);
        if (!changed) {
          changed = true;
          await change(real);
        }
        return row;
      },
    };
    service = build(true);
  };

  and(/^another admin makes "(.*)" a "(.*)" right after the next read$/, (email: string, role: string) => {
    afterNextRead((real) => real.update(email, { role: asRole(role), reviewLanguages: null }));
  });

  and(/^another admin has "(.*)" review (\[.*\]) right after the next read$/, (email: string, json: string) => {
    afterNextRead((real) => real.update(email, { reviewLanguages: JSON.parse(json) as string[] }));
  });

  and(/^another admin removes "(.*)" right after the next read$/, (email: string) => {
    afterNextRead((real) => real.deactivate(email, { at: clock, by: ADMIN.id }));
  });

  and(/^the admin "(.*)" takes the acting admin's role away right after the next read$/, (email: string) => {
    afterNextRead(async (real) => real.update(ADMIN.email, { role: 'user' }, { role: 'admin' }, (await real.findByEmail(email))?.id));
  });

  and(/^"(.*)" removes the acting admin right before the next add is stored$/, (email: string) => {
    const real = repository;
    repository = {
      ...real,
      insert: async (row, by) => {
        await real.deactivate(ADMIN.email, { at: clock, by: (await real.findByEmail(email))?.id ?? '' });
        return real.insert(row, by);
      },
    };
    service = build(true);
  });

  and(/^the review languages stored for "(.*)" should be (null|\[.*\])$/, async (email: string, json: string) => {
    expect((await repository.findByEmail(email))?.reviewLanguages).toEqual(JSON.parse(json));
  });

  then(/^the tokens deleted should be those of "(.*)", at the role "(.*)"$/, (email: string, role: string) => {
    expect(error).toBeUndefined();
    expect(tokensDeleted).toEqual([`${email} ${role}`]);
    tokensDeleted = [];
  });

  then('no more tokens should have been deleted', () => {
    expect(error).toBeUndefined();
    expect(tokensDeleted).toEqual([]);
  });

  then(/^it should fail with "(.*)"$/, (message: string) => {
    expect((error as Error).message).toBe(message);
  });

  and(/^the stored role of "(.*)" should be "(.*)"$/, async (email: string, role: string) => {
    expect((await repository.findByEmail(email))?.role).toBe(role);
  });

  then(/^the role of "(.*)" should be "(.*)"$/, async (email: string, role: string) => {
    expect(error).toBeUndefined();
    expect((await service.get(email)).role).toBe(role);
  });

  then(/^the review languages of "(.*)" should be (\[.*\])$/, async (email: string, json: string) => {
    expect(error).toBeUndefined();
    expect((await service.get(email)).reviewLanguages).toEqual(JSON.parse(json));
  });

  then(/^it should fail as a bad request mentioning "(.*)"$/, (text: string) => {
    expectErrorNamed(error, 'BadRequestError');
    expect((error as Error).message).toContain(text);
  });

  when(/^the admin removes "(.*)"$/, async (email: string) => {
    error = await captureError(async () => {
      ({ access } = await service.remove(email, ADMIN));
    });
  });

  when(/^the admin reads "(.*)"$/, async (email: string) => {
    error = await captureError(() => service.get(email));
  });

  then(/^the user should have been added by "(.*)" at "(.*)"$/, (by: string, iso: string) => {
    expect(error).toBeUndefined();
    expect(created).toMatchObject({ addedBy: by, createdAt: iso });
  });

  then(/^the user should have the id "(.*)"$/, (id: string) => {
    expect(error).toBeUndefined();
    expect(created?.id).toBe(id);
  });

  then(/^the tokens and sessions of "(.*)" should have been removed once, after the deactivation$/, (email: string) => {
    expect(error).toBeUndefined();
    expect(removals.get(email)).toEqual([false]);
  });

  and(/^the tokens and sessions of "(.*)" should have been removed again after the reactivation$/, (email: string) => {
    // Once by the removal (after deactivating), once by the re-add that won (after reactivating): never by a 409.
    expect(removals.get(email)).toEqual([false, true]);
  });

  when(/^two admins add "(.*)" as a "(.*)" at the same time$/, async (email: string, role: string) => {
    const input = { email, role: asRole(role), note: null };
    outcomes = await Promise.allSettled([service.create(input, ADMIN), service.create(input, ADMIN)]);
  });

  then('one should be added and the other should fail as a conflict', () => {
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
    expectErrorNamed(rejected?.reason, 'ConflictError');
  });

  and(/^the tokens and sessions of "(.*)" should not have been removed$/, (email: string) => {
    expect(removals.get(email)).toBeUndefined();
  });

  and(/^"(.*)" should be deactivated at "(.*)" by "(.*)"$/, async (email: string, iso: string, by: string) => {
    const row = await repository.findByEmail(email);
    expect(row?.deactivatedAt?.toISOString()).toBe(iso);
    expect(row?.deactivatedBy).toBe(by);
  });

  and(/^the allowlist should be "(.*)"$/, async (emails: string) => {
    expect((await service.list()).map((user) => user.email).join(', ')).toBe(emails);
  });

  when(/^the admin lists the users with the status "(.*)"$/, async (status: string) => {
    listed = await service.list(listUsersQuerySchema.parse({ status }).status);
  });

  when('the admin lists the users', async () => {
    listed = await service.list();
  });

  then(/^the list should be "(.*)"$/, (expected: string) => {
    const describe = (user: User): string =>
      user.status === 'active' && user.deactivatedAt === null
        ? `${user.email} active`
        : `${user.email} ${user.status} at ${user.deactivatedAt ?? 'never'}`;
    expect(listed.map(describe).join(', ')).toBe(expected);
  });

  then('the removal should succeed', () => {
    expect(error).toBeUndefined();
  });

  then('it should fail as not found', () => {
    expectErrorNamed(error, 'NotFoundError');
  });

  then('it should fail as a conflict', () => {
    expectErrorNamed(error, 'ConflictError');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'users.service.feature'))], [steps]);
