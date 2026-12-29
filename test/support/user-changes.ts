import { MOCK_USER_IDS, type UsersRepository } from '@/features/users';
import type { Role } from '@/shared/auth/auth';

/** The admin who takes the fixtures' only admin away: the repository keeps the last active one (Git Issue #61). */
const SECOND_ADMIN_ID = 'c2000000-0000-4000-8000-0000000000ad';

/** The id of an admin who may change `email`: the fixtures' own, or a second one when it is they who are changed. */
async function adminOver(users: UsersRepository, email: string): Promise<string> {
  if ((await users.findByEmail(email))?.role !== 'admin') return MOCK_USER_IDS.admin;
  await users.insert({
    id: SECOND_ADMIN_ID,
    email: 'second-admin@example.org',
    role: 'admin',
    note: null,
    addedBy: null,
    autoAddManifest: null,
    reviewLanguages: null,
    createdAt: new Date('2026-12-28T00:00:00.000Z'),
    deactivatedAt: null,
    deactivatedBy: null,
  });
  return SECOND_ADMIN_ID;
}

/** Another admin gives the user this role. */
export async function giveRole(users: UsersRepository, email: string, role: Role): Promise<void> {
  expect(await users.update(email, { role }, undefined, await adminOver(users, email))).toMatchObject({ after: { role } });
}

/** Another admin removes the user from the allowlist. */
export async function removeUser(users: UsersRepository, email: string): Promise<void> {
  expect(await users.deactivate(email, { at: new Date(), by: await adminOver(users, email) })).toMatchObject({ email });
}
