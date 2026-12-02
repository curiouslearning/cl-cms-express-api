import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { UserRef } from '@/shared/auth/auth';
import { createUserDirectory, type UserDirectory } from '../users.directory';
import { MOCK_USER_IDS } from '../users.fixtures';
import { createMockUsersRepository } from '../users.repository.mock';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let directory: UserDirectory;
  let answer: UserRef[] = [];

  given(/^a directory over the fixture users, with "(.*)" deactivated$/, async (email: string) => {
    const repository = createMockUsersRepository();
    await repository.deactivate(email, { at: new Date('2026-12-02T10:00:00.000Z'), by: MOCK_USER_IDS.admin });
    directory = createUserDirectory(repository);
  });

  then(/^finding "(.*)" on the allowlist should answer the id "(.*)"$/, async (email: string, id: string) => {
    expect((await directory.findAllowlisted(email))?.id).toBe(id);
  });

  and(/^finding "(.*)" on the allowlist should answer nothing$/, async (email: string) => {
    expect(await directory.findAllowlisted(email)).toBeUndefined();
  });

  and(/^the allowlist should list "(.*)"$/, async (emails: string) => {
    expect((await directory.listAllowlisted()).map((user) => user.email).join(', ')).toBe(emails);
  });

  when(/^usersById is asked for "(.*)"$/, async (ids: string) => {
    answer = await directory.usersById(ids.split(', '));
  });

  when('usersById is asked for no ids', async () => {
    answer = await directory.usersById([]);
  });

  then('it should answer:', (rows: { id: string; email: string; active: string }[]) => {
    expect(answer).toEqual(rows.map((row) => ({ id: row.id, email: row.email, active: row.active === 'true' })));
  });

  then('it should answer nothing', () => {
    expect(answer).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'users.directory.service.feature'))], [steps]);
