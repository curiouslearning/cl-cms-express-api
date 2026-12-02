import type { StepDefinitions } from 'jest-cucumber';
import type { Role } from '@/shared/auth/auth';
import type { UserRecord, UsersRepository } from '../users.repository';

export type UsersRepositoryFactory = () => Promise<UsersRepository>;

let nextId = 0;
const freshId = (): string => `c0000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`;

const user = (email: string, role: Role, createdAt: string, id: string = freshId()): UserRecord => ({
  id,
  email,
  role,
  note: null,
  addedBy: 'admin@curiouslearning.org',
  autoAddManifest: null,
  createdAt: new Date(createdAt),
  deactivatedAt: null,
  deactivatedBy: null,
});

/** The contract every UsersRepository implementation must pass (users.repository.feature). */
export const usersRepositoryContract =
  (factory: UsersRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: UsersRepository;
    let result: unknown;
    let outcomes: unknown[] = [];

    given('a users repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      outcomes = [];
    });

    then(/^the allowlisted emails should be "(.*)"$/, async (emails: string) => {
      expect((await repo.findAll()).map((u) => u.email).join(', ')).toBe(emails);
    });

    and(/^looking up "(.*)" should find the role "(.*)"$/, async (email: string, role: string) => {
      expect((await repo.findByEmail(email))?.role).toBe(role);
    });

    and(/^looking up "(.*)" should find nothing$/, async (email: string) => {
      expect(await repo.findByEmail(email)).toBeUndefined();
    });

    when(/^I allowlist "(.*)" as "(.*)" at "(.*)"$/, async (email: string, role: string, at: string) => {
      result = await repo.insert(user(email, role as Role, at));
    });

    when(/^I allowlist "(.*)" with the id "(.*)"$/, async (email: string, id: string) => {
      result = await repo.insert(user(email, 'user', '2026-12-02T00:00:00.000Z', id));
    });

    then(/^"(.*)" should have the id "(.*)"$/, async (email: string, id: string) => {
      expect((await repo.findByEmail(email))?.id).toBe(id);
    });

    and('no user should be deactivated', async () => {
      const rows = await repo.findAll();
      expect(rows.filter((row) => row.deactivatedAt !== null || row.deactivatedBy !== null)).toEqual([]);
    });

    then(/^the insert should return "(.*)"$/, async (email: string) => {
      expect(result).toEqual(await repo.findByEmail(email));
      expect((result as UserRecord | undefined)?.email).toBe(email);
    });

    and(/^"(.*)" should have been added at "(.*)"$/, async (email: string, at: string) => {
      expect((await repo.findByEmail(email))?.createdAt.toISOString()).toBe(at);
    });

    then('the insert should be refused', () => {
      expect(result).toBeUndefined();
    });

    when(/^two requests allowlist "(.*)" at the same time$/, async (email: string) => {
      outcomes = await Promise.all([
        repo.insert(user(email, 'user', '2026-10-13T00:00:00.000Z')),
        repo.insert(user(email, 'admin', '2026-10-13T00:00:00.000Z')),
      ]);
    });

    then('exactly one insert should succeed', () => {
      expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    });

    when(/^I change the role of "(.*)" to "(.*)"$/, async (email: string, role: string) => {
      result = await repo.update(email, { role: role as Role });
    });

    when(/^I update "(.*)" with nothing$/, async (email: string) => {
      result = await repo.update(email, {});
    });

    then(/^the update should return "(.*)" with the role "(.*)"$/, async (email: string, role: string) => {
      expect(result).toEqual(await repo.findByEmail(email));
      expect((result as UserRecord | undefined)?.role).toBe(role);
    });

    then('the update should return nothing', () => {
      expect(result).toBeUndefined();
    });

    when(/^I remove "(.*)"$/, async (email: string) => {
      result = await repo.deleteByEmail(email);
    });

    then(/^the removal should report (true|false)$/, (expected: string) => {
      expect(result).toBe(expected === 'true');
    });

    when(/^I reassign the auto-add target "(.*)" to "(.*)"$/, async (from: string, to: string) => {
      await repo.reassignAutoAddManifest(from, to);
    });

    when(/^I reassign the auto-add target "(.*)" to nothing$/, async (from: string) => {
      await repo.reassignAutoAddManifest(from, null);
    });

    then(/^"(.*)" should auto-add to "(.*)"$/, async (email: string, target: string) => {
      expect((await repo.findByEmail(email))?.autoAddManifest).toBe(target);
    });

    then(/^"(.*)" should auto-add to nothing$/, async (email: string) => {
      expect((await repo.findByEmail(email))?.autoAddManifest).toBeNull();
    });
  };
