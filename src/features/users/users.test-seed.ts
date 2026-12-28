import { randomUUID } from 'node:crypto';
import type { UsersRepository } from './users.repository';

/**
 * MIGRATION.md M23: the test environment's admins. Test only: added at start-up when `CMS_DEPLOYMENT=test`, never in
 * any other deployment.
 */
export const TEST_ENVIRONMENT_ADMINS = ['miguelc@codev.com', 'miguelc@curiouslearning.org'] as const;

export const TEST_SEED_NOTE = 'Test environment admin (MIGRATION.md M23)';

/**
 * Adds every test admin that is not on the allowlist yet. An existing entry is left exactly as it is (its role may
 * have been changed on purpose, or it may have been removed on purpose: a deactivated row stays deactivated).
 * Returns the emails it added; a second run adds nothing.
 */
export async function ensureTestAllowlist(
  repository: UsersRepository,
  now: () => Date = () => new Date(),
  generateId: () => string = randomUUID,
): Promise<string[]> {
  const added: string[] = [];
  for (const email of TEST_ENVIRONMENT_ADMINS) {
    const row = await repository.insert({
      id: generateId(),
      email,
      role: 'admin',
      note: TEST_SEED_NOTE,
      addedBy: null,
      autoAddManifest: null,
      reviewLanguages: null,
      createdAt: now(),
      deactivatedAt: null,
      deactivatedBy: null,
    });
    if (row) added.push(email);
  }
  return added;
}
