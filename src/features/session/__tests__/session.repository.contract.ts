import type { StepDefinitions } from 'jest-cucumber';
import type { SessionsRepository } from '../session.repository';

export type SessionsRepositoryFactory = () => Promise<SessionsRepository>;

/** The contract every SessionsRepository implementation must pass (session.repository.feature). */
export const sessionsRepositoryContract =
  (factory: SessionsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: SessionsRepository;
    let deleted: boolean | undefined;

    given('an empty sessions repository', async () => {
      repo = await factory();
      deleted = undefined;
    });

    when(/^I store the session "(.*)" for "(.*)" created at "(.*)"$/, async (id: string, email: string, at: string) => {
      const row = { id, email, createdAt: new Date(at), expiresAt: null, name: null, picture: null };
      expect(await repo.insert(row)).toEqual(row);
    });

    when(
      /^I store the session "(.*)" for "(.*)" named "(.*)" with the picture "(.*)"$/,
      async (id: string, email: string, name: string, picture: string) => {
        const row = { id, email, createdAt: new Date('2026-10-21T00:00:00.000Z'), expiresAt: null, name, picture };
        expect(await repo.insert(row)).toEqual(row);
      },
    );

    when(/^I store the session "(.*)" for "(.*)" ending at "(.*)"$/, async (id: string, email: string, at: string) => {
      const row = { id, email, createdAt: new Date('2026-12-01T00:00:00.000Z'), expiresAt: new Date(at), name: null, picture: null };
      expect(await repo.insert(row)).toEqual(row);
    });

    let moved: boolean | undefined;

    when(/^I move the end of the session "(.*)" to "(.*)"$/, async (id: string, at: string) => {
      moved = await repo.setExpiresAt(id, new Date(at));
    });

    then(/^the move should report (true|false)$/, (expected: string) => {
      expect(moved).toBe(expected === 'true');
    });

    then(/^the session "(.*)" should end at "(.*)"$/, async (id: string, at: string) => {
      expect((await repo.findById(id))?.expiresAt?.toISOString()).toBe(at);
    });

    then(/^the session "(.*)" should have no stored end$/, async (id: string) => {
      const row = await repo.findById(id);
      expect(row).toBeDefined();
      expect(row?.expiresAt).toBeNull();
    });

    then(/^the session "(.*)" should have the name "(.*)" and the picture "(.*)"$/, async (id: string, name: string, picture: string) => {
      const row = await repo.findById(id);
      expect([row?.name, row?.picture]).toEqual([name, picture]);
    });

    then(/^the session "(.*)" should have no name and no picture$/, async (id: string) => {
      const row = await repo.findById(id);
      expect([row?.name, row?.picture]).toEqual([null, null]);
    });

    then(
      /^the session "(.*)" should belong to "(.*)" and be created at "(.*)"$/,
      async (id: string, email: string, at: string) => {
        const row = await repo.findById(id);
        expect(row?.email).toBe(email);
        expect(row?.createdAt.toISOString()).toBe(at);
      },
    );

    and(/^the session "(.*)" should not exist$/, async (id: string) => {
      expect(await repo.findById(id)).toBeUndefined();
    });

    when(/^I delete every session of "(.*)"$/, async (email: string) => {
      await repo.deleteByEmail(email);
    });

    when(/^I delete the session "(.*)"$/, async (id: string) => {
      deleted = await repo.deleteById(id);
    });

    then(/^the delete should report (true|false)$/, (expected: string) => {
      expect(deleted).toBe(expected === 'true');
    });
  };
