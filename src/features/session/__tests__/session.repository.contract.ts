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
      const row = { id, email, createdAt: new Date(at) };
      expect(await repo.insert(row)).toEqual(row);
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

    when(/^I delete the session "(.*)"$/, async (id: string) => {
      deleted = await repo.deleteById(id);
    });

    then(/^the delete should report (true|false)$/, (expected: string) => {
      expect(deleted).toBe(expected === 'true');
    });
  };
