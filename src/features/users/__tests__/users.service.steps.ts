import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ROLES, type Role } from '@/shared/auth/auth';
import { createMockUsersRepository } from '../users.repository.mock';
import { createUsersService } from '../users.service';
import type { User } from '../users.types';

const feature = loadFeature(featurePath(__dirname, 'users.service.feature'));

const asRole = (value: string): Role => {
  const role = ROLES.find((r) => r === value);
  if (!role) throw new Error(`Unknown role ${value}`);
  return role;
};

defineFeature(feature, (test) => {
  let clock: Date;
  let created: User;

  const service = () =>
    createUsersService({
      repository: createMockUsersRepository(),
      manifestExists: () => Promise.resolve(true),
      now: () => clock,
    });

  beforeEach(() => {
    clock = new Date();
  });

  test('Adding a user records who added them and when', ({ given, when, then }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    when(/^"(.*)" adds "(.*)" as a "(.*)"$/, async (by: string, email: string, role: string) => {
      created = await service().create({ email, role: asRole(role), note: null, autoAddManifest: null }, by);
    });
    then(/^the user should have been added by "(.*)" at "(.*)"$/, (by: string, iso: string) => {
      expect(created).toMatchObject({ addedBy: by, createdAt: iso });
    });
  });

  test('Only admins may manage users', ({ then, and }) => {
    const permissions = (role: string) => service().me({ email: 'someone@example.org', role: asRole(role), credential: 'session' }).permissions;
    then(/^an "(.*)" should be allowed to manage users$/, (role: string) => {
      expect(permissions(role).canManageUsers).toBe(true);
    });
    and(/^a "(.*)" should not be allowed to manage users$/, (role: string) => {
      expect(permissions(role).canManageUsers).toBe(false);
      expect(permissions(role).canEdit).toBe(true);
    });
    and(/^a "(.*)" should not be allowed to edit$/, (role: string) => {
      expect(permissions(role).canEdit).toBe(false);
    });
  });
});
