import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ROLES, type Role } from '@/shared/auth/auth';
import type { UsersRepository } from '../users.repository';
import { createMockUsersRepository } from '../users.repository.mock';
import { ensureTestAllowlist, TEST_SEED_NOTE } from '../users.test-seed';

const asRole = (value: string): Role => {
  const role = ROLES.find((r) => r === value);
  if (!role) throw new Error(`Unknown role ${value}`);
  return role;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: UsersRepository;
  let added: string[];

  beforeEach(() => {
    repository = createMockUsersRepository();
    added = [];
  });

  given('an allowlist without the test admins', async () => {
    expect(await repository.findByEmail('miguelc@codev.com')).toBeUndefined();
    expect(await repository.findByEmail('miguelc@curiouslearning.org')).toBeUndefined();
  });

  given(/^an allowlist where "(.*)" is a "(.*)"$/, async (email: string, role: string) => {
    await repository.insert({
      id: 'c1000000-0000-4000-8000-000000000001',
      email,
      role: asRole(role),
      note: null,
      addedBy: 'admin@curiouslearning.org',
      autoAddManifest: null,
      reviewLanguages: null,
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
      deactivatedAt: null,
      deactivatedBy: null,
    });
  });

  when(/^the test allowlist is ensured at "(.*)"$/, async (iso: string) => {
    added = await ensureTestAllowlist(repository, () => new Date(iso));
  });

  then(
    /^"(.*)" should be an admin added at "(.*)" with the test seed note$/,
    async (email: string, iso: string) => {
      const user = await repository.findByEmail(email);
      expect(user).toMatchObject({ email, role: 'admin', note: TEST_SEED_NOTE, addedBy: null });
      expect(user?.createdAt.toISOString()).toBe(iso);
    },
  );

  then(/^"(.*)" should still be a "(.*)"$/, async (email: string, role: string) => {
    expect(await repository.findByEmail(email)).toMatchObject({ role, note: null });
  });

  and(/^the run should report (\d+) added$/, (count: string) => {
    expect(added).toHaveLength(Number(count));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'users.test-seed.service.feature'))], [steps]);
